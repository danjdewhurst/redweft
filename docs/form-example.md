# Test a POST form without a server

Complete steps 1 to 3 of the [greeting application](start.md) with Redweft alpha.16 or later. Keep the manifest, lock file and `src/main.blood`. You’ll add a second executable that renders a form and previews a greeting in memory. Both routes stay out of the public catalog.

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

    @http.post(path: "/preview", max_body: 256)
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

priv fn send(method: http.Method, target: str, headers: str, body: str) -> http.Response {
    let checks = api().body_checks() ?? return http.Response.status(500)
    provide { Handlers, Invitations.Http.App, redweft.CheckedBodies(checks) } {
        http.call(method, target, headers, body)
    }
}

priv fn request(method: http.Method, target: str) -> http.Response {
    send(method, target, "", "")
}

priv fn sample(method: http.Method, target: str) -> http.Response {
    let guest = Guest { display_name: "Ada & Sam" }
    send(method, target, "Content-Type: application/x-www-form-urlencoded", http.format_query(guest))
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
        redweft.Cli {
            api: api(), fixture: .Some(request), body_fixture: .Some(send), examples: [example],
        }.run()?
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

## Send your own form

Use `+` for a space and `%26` for an ampersand inside the name. The `form` argument sets the request media type. The `--json` option selects the output format.

```sh
printf '%s' 'display-name=Lea+%26+Bo' | ./forms request POST /preview --body-stdin form --json
```

Expect HTTP 200 and `"Welcome, Lea & Bo!"` in `result.body`. Add `&extra=x` to the form to get HTTP 400. Change `form` to `json` in the original command to get HTTP 415.

The sample and custom requests both call `send`. The [request layer](request-checks.md#choose-how-to-answer) checks the size of the encoded body, the media type and the exact set of form keys. Each CLI invocation prepares checks for one request. In a server, prepare them once at startup.

The route accepts up to 256 bytes. A UTF-8 body of 257 to 65,536 bytes gets HTTP 413. Above that, the [CLI](cli.md#send-json-or-a-form-from-stdin) stops before dispatch with `body_too_large` and exits 2.

## Rename the field

Change `@http.Query(name: "display-name")` to `@http.Query(name: "recipient")`. Add this test to `src/forms.blood`.

```blood
test "a stale form omits the required recipient" {
    let path = Invitations.Http.Url {}.preview()
    let media = "Content-Type: application/x-www-form-urlencoded"
    assert send(.Post, path, media, "display-name=Ada").status == 400
}
```

Run the build and example commands again. The rendered input and inspection now show `recipient`. The typed example still returns the same greeting because the encoder follows the alias. The old `printf` command sends `display-name` and gets HTTP 400. Change the key to `recipient` to get HTTP 200.

For an application that writes data, check permissions in the operation. The [tracker’s request layer](../examples/tracker/src/requests.blood) also checks the editor role before it reads the input. For a record with separate form and JSON names, see the [CLI guide](cli.md#inspect-a-post-form).
