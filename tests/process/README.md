# Linux process fixtures

Use this test package when a command needs a real terminal on stdin, a directory on stdin or a stdout pipe with no reader. It uses Blood’s process runtime and six POSIX functions. Linux needs the system development libraries for `openpty` and a mounted `/dev/pts`.

Add `process_test` as a workspace member and grant the test driver `allow_ffi: true` and `.Process`, as in [the integration manifest](../package.blood). Provide `process_test.Posix` alongside `std.sys.Host` in the driver. Before parsing test arguments, handle the launcher call.

```blood
let args = std.os.args()
if process_test.dispatch(args)? is .Some(status) { return status }
```

Use `process_test.wrap(cmd, .TerminalInput)`, `.DirectoryInput` or `.BrokenOutput` before spawning the command. Keep input empty when replacing stdin. Use an explicit executable path and a timeout. The [CLI tests](../src/cli/driver.blood) check both output streams. The [agent tests](../src/agent_store.blood) send a write through stdin, lose the reply and check the retry.

The wrapped command starts another copy of the driver. Only this copy redirects descriptors. It keeps the terminal master open while the target runs and waits in the same process group. The target receives the original arguments, working directory and environment. The driver returns the target’s exit code or 125 if the target terminated by signal or the launcher arguments were invalid.
