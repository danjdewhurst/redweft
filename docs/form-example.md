# Test a POST form without a server

Complete steps 1 to 3 of the [greeting application](start.md). Keep the manifest, lock file and `src/main.blood`. You’ll add a second executable that renders a form and previews a greeting in memory. Both routes stay out of the public catalog.

## Connect the form to its handler

Save this as `src/forms.blood`. The browser sends `display-name` for the Blood member `display_name`. The label uses a stable input ID. The form gets its submission URL and field name from the service.

```blood
namespace greet.forms

@derive(http.Query)
pub struct Guest {
    @http.Query(name: "display-name")
    pub display_name: str,
}

@derive(http.Api, redweft.FormBodies)
pub service Invitations {
    @http.get(path: "/")
    fn page() -> http.Response

    @http.post(path: "/preview")
    @http.form(input)
    fn preview(input: Guest) -> str
}

priv fn api() -> redweft.Api {
    redweft.Api {
        contract: Invitations.Http.contract(), handler: "greet.forms.Handlers",
        form_bodies: Invitations.form_bodies(), effects: .Some([]),
    }
}

pub layer Handlers: Invitations {
    fn page() -> http.Response {
        let key = api().form_name("invitations.preview", "display_name") ??
            return http.Response.text(500, "Check the guest field.")
        let action = Invitations.Http.Url {}.preview()
        let form = html"""
        <form method="post" action="$action">
          <label for="guest">Guest name</label>
          <input id="guest" name="$key" required>
          <button type="submit">Preview</button>
        </form>
        """
        http.Response.html(200, move form)
    }

    fn preview(input: Guest) -> str { "Welcome, ${input.display_name}!" }
}

priv fn request(method: http.Method, target: str) -> http.Response {
    provide { Handlers, Invitations.Http.App } {
        http.call(method, target)
    }
}

priv fn sample(method: http.Method, target: str) -> http.Response {
    let guest = Guest { display_name: "Ada & Sam" }
    provide { Handlers, Invitations.Http.App } {
        http.call(method, target, "Content-Type: application/x-www-form-urlencoded", http.format_query(guest))
    }
}

priv fn welcomed(reply: http.Response) -> bool {
    let body = std.text.from_utf8_slice(reply.body.as_bytes()) ?? return false
    body == "Welcome, Ada & Sam!"
}

pub fn main() -> u8 fails { std.sys.IoError } {
    let example = redweft.Example {
        name: "guests", operation: "invitations.preview",
        target: Invitations.Http.Url {}.preview(), fixture: sample, check: .Some(welcomed),
    }
    provide { std.sys.Host } {
        redweft.Cli { api: api(), fixture: .Some(request), examples: [example] }.run()?
    }
}

test "the ampersand stays in the guest name" {
    let reply = sample(.Post, Invitations.Http.Url {}.preview())
    assert reply.status == 200
    assert welcomed(reply)
}
```

## Run the example

From the project directory, run these commands.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.forms.main --frozen -o ./forms
./forms request GET /
./forms inspect invitations.preview
./forms example guests --json
./forms verify guests --json
```

The GET prints a form with `action="/preview"` and `name="display-name"`. Inspection lists `display-name` as a required string. The example uses `http.format_query` to encode the guest, including the literal ampersand.

`example guests` shows status 200 and the body `"Welcome, Ada & Sam!"`. The final command checks both values. If the ampersand splits the name into two fields, the check fails even if the handler returns 200.

## Rename the field

Change `@http.Query(name: "display-name")` to `@http.Query(name: "recipient")`. Add this test to `src/forms.blood`.

```blood
test "a stale form omits the required recipient" {
    provide { Handlers, Invitations.Http.App } {
        let path = Invitations.Http.Url {}.preview()
        let media = "Content-Type: application/x-www-form-urlencoded"
        assert http.call(.Post, path, media, "display-name=Ada").status == 400
    }
}
```

Run the same commands again. The rendered input and inspection now show `recipient`. The typed example still returns the same greeting because the encoder follows the alias. A form opened before the rename sends only the old key and receives HTTP 400.

Blood ignores extra form keys. In the current checkout, you can [check the media type and reject extra keys](request-checks.md) before the handler runs. The [tracker’s request layer](../examples/tracker/src/requests.blood) also checks the editor role. For a record with separate form and JSON names, see the [CLI guide](cli.md#inspect-a-post-form).
