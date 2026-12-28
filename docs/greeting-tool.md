# Offer a greeting over MCP

Start with the working application from [steps 1 to 3 of the installation guide](start.md). You’ll build a second executable that calls the same Blood handler as HTTP. A client sends one JSON-RPC message per line over standard I/O. No account, database or network listener is needed.

The greeting is public to every client of this process. To restrict an operation, select tools for the caller and check permission again in the operation. See the [tracker’s role checks](actions.md).

## 1. Add the adapter

Insert these entries in the `deps` list of `package.blood`. Keep the existing dependencies and grants. Pin both Redweft packages to the same tag.

```blood
        Dep {
            name: "redweft.mcp"
            source: .Git { url: "https://github.com/danjdewhurst/redweft.git", tag: "v0.1.0-alpha.15", path: "redweft-mcp" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
        }
        Dep { name: "mcp", source: .Blood, caps: [] }
        Dep { name: "mcp.stdio", source: .Blood, caps: [.Stdio] }
        Dep { name: "jsonrpc", source: .Blood, caps: [] }
```

Blood checks the capabilities of the whole dependency chain, including Redweft’s CLI. The adapter itself performs no I/O. The program below uses `mcp.stdio` to read calls and write replies.

## 2. Connect the handler

Keep `src/main.blood`. Save the following as `src/agent.blood`. The program selects one tool and checks that its handler still takes a required text query argument. It reads the argument’s public name from the selected action.

```blood
namespace greet.agent

priv fn reply(mut session: mcp.Session, visible: redweft.Catalog, call: mcp.Tool.Call) -> mcp.ReplyStatus {
    let request = try { redweft.mcp.decode(visible, call)? } catch {
        error => return session.reply_error(call.id, jsonrpc.RpcError.invalid_params(error.message)),
    }
    let key = request.action.arguments[0].name
    let name = request.arguments.get_cloned(key) ??
        return session.reply_error(call.id, jsonrpc.RpcError.invalid_params("Supply a name."))
    let greeting = provide { greet.Handlers } { greet.Greetings.hello(name) }
    session.reply_tool(call.id, mcp.Tool.Result.text(move greeting))
}

priv fn serve() -> u8 needs { std.sys.Stdio }
    fails { redweft.Diagnostic, mcp.Error, mcp.stdio.Error } {
    let visible = greet.api().catalog(["greetings.hello"])?
    let action = visible.actions[0]
    if action.method != "GET" || action.arguments.len() != 1 ||
        action.arguments[0].location != "query" || action.arguments[0].kind != .Text ||
        !action.arguments[0].required {
        fail redweft.Diagnostic { code: "unsupported_tool", message: "Check the greeting argument." }
    }
    let tools = mcp.Catalog.new(tools: [redweft.mcp.tool(action)?])?
    let session = mcp.Session.new(mcp.Session.Config.new("greet", "1"), move tools)?
    let runner = mcp.stdio.Runner.new()
    while runner.next(mut session)? is .Some(event) {
        if event is .CallTool(call) {
            let _ = reply(mut session, visible, call)
        }
    }
    if runner.stop_reason() is .BrokenPipe { return 1 }
    0
}

pub fn main() -> u8 {
    provide { std.sys.Host } {
        try { serve()? } catch {
            _ => {
                std.sys.Stdio.eprintln("Check the greeting action and standard I/O.")
                1u8
            },
        }
    }
}
```

## 3. Build the executable

Allow network access for the two package commands, then work offline. Commit the updated lock file.

```sh
unset BLOOD_OFFLINE
blood pkg lock
blood pkg fetch
export BLOOD_OFFLINE=1
blood pkg info redweft.mcp --frozen --json
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.agent.main --dev --frozen -o ./greet-agent
```

## 4. Try a call

Save these four lines as `hello.jsonl`. If you already changed the query key in [step 4](start.md#4-change-the-route), use `"display-name"` in the last `arguments` object.

```jsonl
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"example","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"greetings.hello","arguments":{"name":"Ada"}}}
```

Run `./greet-agent < hello.jsonl`. Expect three replies. The notification gets no reply. The tool list contains only `greetings.hello`. The last reply contains `Hello, Ada!` in `result.content[0].text`. An empty arguments object produces error `-32602`.

To use an MCP client, set its stdio command to the absolute path of `greet-agent`. Let the client supply standard input. Keep program diagnostics on standard error.
