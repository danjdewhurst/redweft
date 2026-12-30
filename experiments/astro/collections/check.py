#!/usr/bin/env python3
"""Compare two publications against explicit expectations in a private directory."""

import argparse
import json
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import NamedTuple


HERE = Path(__file__).resolve().parent
SITE = "https://journal.example"
PRIVATE = ("notes/proof", "Unreleased chart", "Withheld sketch")


class Post(NamedTuple):
    id: str
    title: str
    author: str
    date: str
    body: str
    tide: bool = True

    @property
    def url(self):
        return f"/posts/{self.id}/"


RIDGE = Post("notes/path", "The ridge", "Remy Beck", "2025-03-02", "The ridge path crosses three fields.", False)
BELLS = Post("bells", "Bells & buoys", "Ada Vale", "2025-03-01", "A bell rang twice across the channel.")
EBB = Post("harbour/ebb", "Low tide", "Remy Beck", "2025-03-01", "Look for green glass in the pools.")
DAWN = Post("harbour/dawn", "First light", "Ada Vale", "2024-02-29", "At dawn the east wall caught the sun.")
SUNRISE = Post("harbour/sunrise", "A calm morning", "Ada Finch", "2025-04-01", "At sunrise the east wall caught the sun.")


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.text = []
        self.links = []
        self.tags = []
        self.feed(path.read_text())
        self.close()

    def handle_starttag(self, tag, attrs):
        self.tags.append(tag)
        if tag == "a":
            self.links.append(dict(attrs)["href"])

    def handle_data(self, data):
        if data.strip():
            self.text.append(data.strip())


def verify(root, posts, astro, excluded):
    pages = [post for post in posts if post.tide]
    offsets = range(0, max(1, len(pages)), 2)
    expected = {post.url[1:] + "index.html" for post in posts}
    expected |= {f"tides/{i // 2 + 1}/index.html" for i in offsets}
    expected |= {"feed.xml", "search.json", "harbour.css"}
    expected |= {"sitemap-index.xml", "sitemap-0.xml"} if astro else {"sitemap.xml"}
    actual = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}
    assert actual == expected, (root, actual ^ expected)
    for name in actual:
        text = (root / name).read_text()
        for token in (*PRIVATE, *excluded):
            assert token not in text, (root, name, token)

    for post in posts:
        page = Page(root / post.url[1:] / "index.html")
        assert {"article", "h1", "time"} <= set(page.tags), post.id
        assert " ".join(page.text) == f"{post.title} {post.title} {post.author} {post.date} {post.body}", post.id
        if post == EBB:
            assert "span" in page.tags
        if post.id in (DAWN.id, SUNRISE.id):
            assert "strong" in page.tags
    for i in offsets:
        number = i // 2 + 1
        batch = pages[i:i + 2]
        page = Page(root / "tides" / str(number) / "index.html")
        links = [post.url for post in batch]
        labels = [p.title for p in batch] or ["No tide notes."]
        if i > 0:
            links.append(f"/tides/{number - 1}/")
            labels.append("Newer notes")
        if i + 2 < len(pages):
            links.append(f"/tides/{number + 1}/")
            labels.append("Older notes")
        assert page.links == links, (root, number, page.links)
        assert page.text == [f"Tides {number}"] * 2 + labels, (root, page.text)

    feed = ET.parse(root / "feed.xml").findall("channel/item")
    assert [i.findtext("link") for i in feed] == [SITE + p.url for p in posts]
    assert [i.findtext("guid") for i in feed] == [SITE + p.url for p in posts]
    assert [i.findtext("title") for i in feed] == [p.title for p in posts]
    assert [parsedate_to_datetime(i.findtext("pubDate")).date().isoformat() for i in feed] == [p.date for p in posts]
    if astro:
        index = ET.parse(root / "sitemap-index.xml")
        assert [n.text for n in index.findall(".//{*}loc")] == [SITE + "/sitemap-0.xml"]
    sitemap = ET.parse(root / ("sitemap-0.xml" if astro else "sitemap.xml"))
    assert sorted(n.text for n in sitemap.findall(".//{*}loc")) == sorted(SITE + p.url for p in posts)
    search = json.loads((root / "search.json").read_text())["pages"]
    assert [(row["path"], row["title"]) for row in search] == [(p.url, p.title) for p in posts]
    for row, post in zip(search, posts):
        body = row["body"] if astro else " ".join(section["text"] for section in row["sections"])
        assert " ".join(post.body.split()[-3:]) in body, post.id
        if not astro:
            assert row["published"] == post.date, post.id


def command(project, args, status=0):
    result = subprocess.run(args, cwd=project, capture_output=True, text=True, timeout=120)
    if result.returncode != status:
        raise AssertionError((args, result.returncode, result.stdout, result.stderr))
    return result


def reference(project, upgrade):
    pin = HERE.parent / ("upgrade" if upgrade else "baseline")
    if not (pin / "node_modules/astro/package.json").is_file():
        raise SystemExit(f"Install the shared {pin.name} dependencies first. See collections/README.md.")
    versions = {"astro": "7.5.5" if upgrade else "7.3.3", "@astrojs/rss": "4.0.20", "@astrojs/sitemap": "3.7.8"}
    for name, version in versions.items():
        info = json.loads((pin / "node_modules" / name / "package.json").read_text())
        assert info["version"] == version, (name, info["version"])
    assert command(project, ["node", "--version"]).stdout.strip() == "v26.15.1"
    assert command(project, ["npm", "--version"]).stdout.strip() == "11.21.3"
    shutil.copytree(HERE / "reference", project, dirs_exist_ok=True)
    (project / "public").mkdir()
    shutil.copy(project / "fixtures/harbour.css", project / "public/harbour.css")
    shutil.copy(pin / "package.json", project)
    (project / "node_modules").symlink_to(pin / "node_modules", target_is_directory=True)
    print("Astro", versions["astro"], "with Node 26.15.1 and npm 11.21.3")


def exercise(project, binary, astro, upgrade):
    src = project / "fixtures"
    build = ["node", "node_modules/astro/bin/astro.mjs", "build"]
    old = ("harbour/dawn", "First light", "Ada Vale", "At dawn")

    def native(args, status):
        result = command(project, [binary, *args], status)
        assert not result.stderr, result.stderr
        payload = json.loads(result.stdout)
        assert payload["version"] == 1
        return payload["error" if status else "result"]

    def reference_build(status=0):
        # Keep the content cache, but force a new export tree on every build.
        if (project / "dist").exists():
            shutil.rmtree(project / "dist")
        return command(project, build, status)

    def snapshot(stage, posts, excluded=()):
        if astro:
            result = reference_build()
            assert "[ERROR]" not in result.stderr, result.stderr
            verify(project / "dist", posts, True, excluded)
        out = project.parent / stage
        assert native([out], 0) == {"posts": len(posts)}
        verify(out, posts, False, excluded)
        print(f"{stage}: {len(posts)} published posts, pages, RSS, sitemap and search checked")

    assert native([], 2)["code"] == "usage"
    assert native(["--unknown"], 2)["code"] == "usage"
    initial = [RIDGE, BELLS, EBB, DAWN]
    snapshot("initial", initial)
    if astro:
        command(project, ["node", "check-pages.mjs", project.parent / "initial"])
    assert native([project.parent / "initial"], 1)["code"] == "static_output_exists"
    verify(project.parent / "initial", initial, False, ())

    # Same bytes and ID, different source. Exercise the warm-cache path as
    # well as the different-body duplicates below.
    twin = src / "posts/twin.md"
    shutil.copy(src / "posts/bells.md", twin)
    error = native(["duplicate"], 1)
    assert (error["code"], error["field"], error["source"]) == ("collection_duplicate", "id", "posts/twin.md")
    assert "posts/bells.md" in error["message"] and not (project / "duplicate").exists()
    if astro:
        copy = reference_build(1 if upgrade else 0)
        if upgrade:
            assert all(s in copy.stderr for s in ("DuplicateContentEntrySlugError", "bells.md", "twin.md"))
        else:
            verify(project / "dist", initial, True, ())
        print("Identical copy rejected" if upgrade else "Difference: identical copy accepted by warm Astro build")
    twin.unlink()

    # Retain the reference's content cache. A successful exit can hide stale data.
    authors = src / "authors.yaml"
    authors.unlink()
    missing = native(["missing"], 1)
    assert missing["code"] == "collection_input" and missing["source"] == "authors.yaml"
    assert not (project / "missing").exists()
    if astro:
        result = reference_build()
        assert "File not found: ./fixtures/authors.yaml" in result.stderr
        verify(project / "dist", initial, True, ())
        print("Difference: missing authors.yaml reused cached authors in Astro. Redweft rejected the build.")
    shutil.copy(HERE / "fixtures/authors.yaml", authors)

    content = authors.read_text()
    authors.write_text(content.replace("id: ada", "id: ada\n  draft: true"))
    error = native(["draft-author"], 1)
    assert error["code"] == "collection_reference" and error["field"] == "author"
    assert error["source"] == "posts/bells.md" and not (project / "draft-author").exists()
    if astro:
        assert "author who is published" in reference_build(1).stderr
    authors.write_text(content)

    # Each refused build must identify this edit. An unrelated crash is a failure.
    cases = [
        ("posts/bells.md", "id: bells", "id: bad id", "id", "harbour_id", "Invalid string"),
        ("posts/bells.md", "id: bells", "id: ../outside", "id", "harbour_id", "Invalid string"),
        ("posts/harbour/dawn.md", "2024-02-29", "2023-02-29", "published", "frontmatter_type", "Invalid ISO date"),
        ("posts/harbour/dawn.md", "author: ada", "author: absent", "author", "collection_reference", "existing author"),
        ("posts/notes/proof.md", "author: ada", "author: absent", "author", "collection_reference", "existing author"),
        ("posts/harbour/dawn.md", "id: harbour/dawn", "id: bells", "id", "collection_duplicate", "DuplicateContentEntrySlugError"),
        ("posts/harbour/ebb.mdx", "id: harbour/ebb", "id: bells", "id", "collection_duplicate", "duplicate id in"),
        ("authors.yaml", "id: remy", "id: ada", "id", "collection_duplicate", "DuplicateContentEntrySlugError"),
        ("authors.yaml", "name: Remy Beck", 'name: ""', "name", "frontmatter_type", "Too small"),
        ("posts/harbour/ebb.mdx", "draft: false", 'draft: "false"', "draft", "frontmatter_type", "boolean"),
        ("posts/notes/path.md", "title: The ridge", 'title: " "', "title", "frontmatter_type", "Too small"),
    ]
    for name, before, after, field, code, hint in cases:
        path = src / name
        original = path.read_text()
        assert original.count(before) == 1
        path.write_text(original.replace(before, after))
        error = native(["refused"], 1)
        assert not (project / "refused").exists()
        assert (error["code"], error["field"]) == (code, field), error
        assert error["source"] == (name + "[1]" if name == "authors.yaml" else name), error
        assert field in error["message"] and "Withheld sketch" not in error["message"], error
        if astro:
            log = reference_build(1).stderr
            assert name in log and hint in log, log
        path.write_text(original)
    print(f"{len(cases)} schema, reference and duplicate-ID failures checked")

    dawn = src / "posts/harbour/dawn.md"
    changed = dawn.read_text().replace(DAWN.id, SUNRISE.id).replace(DAWN.title, SUNRISE.title)
    changed = changed.replace(DAWN.date, SUNRISE.date).replace("At dawn", "At sunrise")
    dawn.rename(dawn.with_name("sunrise.md")).write_text(changed)
    authors.write_text(authors.read_text().replace(DAWN.author, SUNRISE.author))
    snapshot("edited", [SUNRISE, RIDGE, BELLS._replace(author=SUNRISE.author), EBB], old)

    bells = src / "posts/bells.md"
    bells.write_text(bells.read_text().replace("topic: tides", "topic: tides\ndraft: true"))
    (src / "posts/harbour/ebb.mdx").unlink()
    removed = (*old, BELLS.url, EBB.url, "A bell rang", "green glass")
    snapshot("retired", [SUNRISE, RIDGE], removed)

    sunrise = dawn.with_name("sunrise.md")
    sunrise.write_text(sunrise.read_text().replace("author: ada", "author: ada\ntopic: walks"))
    snapshot("empty-query", [SUNRISE._replace(tide=False), RIDGE], removed)
    if astro:
        shutil.copy(HERE / "fixtures/readings.json", src)
        shutil.copy(project / "live.json.js", project / "src/pages")
        command(project, ["node", "check-live.mjs"])
        print("Astro live loader checked against the shared readings")


def main():
    if not __debug__:
        raise SystemExit("Run Python with assertions enabled.")
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--native-only", action="store_true", help="Skip Astro and Node entirely.")
    modes.add_argument("--upgrade", action="store_true", help="Use Astro 7.5.5 separately.")
    parser.add_argument("--binary", type=Path, help="Reuse an executable tested by build-native.sh.")
    options = parser.parse_args()
    os.environ.update(BLOOD_OFFLINE="1", ASTRO_TELEMETRY_DISABLED="1", ASTRO_DISABLE_UPDATE_CHECK="true",
                      CI="1", TZ="UTC", npm_config_offline="true")
    with tempfile.TemporaryDirectory(prefix="harbour-") as temp:
        root = Path(temp)
        binary = options.binary.resolve() if options.binary else root / "harbour"
        if not options.binary:
            subprocess.run([HERE / "build-native.sh", binary], check=True)
        project = root / "journal"
        shutil.copytree(HERE / "fixtures", project / "fixtures", ignore=shutil.ignore_patterns("readings.json"))
        if not options.native_only:
            reference(project, options.upgrade)
        exercise(project, binary, not options.native_only, options.upgrade)


if __name__ == "__main__":
    main()
