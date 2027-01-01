// Test-only provider for the OpenTelemetry API vendored in this pinned Next
// release. No SDK, network exporter, baggage, or raw HTTP attributes.
import { AsyncLocalStorage } from 'node:async_hooks';
import { context, propagation, ROOT_CONTEXT, trace, SpanStatusCode } from 'next/dist/compiled/@opentelemetry/api';

const types = new Set([
  'Instrumentation.register', 'BaseServer.handleRequest',
  'AppRender.getBodyResult', 'AppRouteRouteHandlers.runHandler',
]);

export function install(parse, emit) {
  const contexts = new AsyncLocalStorage();
  context.setGlobalContextManager({
    active: () => contexts.getStore() ?? ROOT_CONTEXT,
    with: (ctx, fn, receiver, ...args) => contexts.run(ctx, () => fn.apply(receiver, args)),
    bind: (ctx, fn) => function (...args) { return contexts.run(ctx, () => fn.apply(this, args)); },
  });
  propagation.setGlobalPropagator({
    fields: () => ['traceparent'],
    inject() {},
    extract(ctx, carrier, getter) {
      const value = parse(getter.get(carrier, 'traceparent'));
      if (!value) return ctx;
      const [, traceId, spanId, flags] = value.split('-');
      return trace.setSpanContext(ctx, { traceId, spanId, traceFlags: parseInt(flags, 16), isRemote: true });
    },
  });
  // Fixture-local IDs keep the report independent of a random source.
  let id = 0;
  // The caller's span for each local span, so that the check can follow nested spans.
  const callers = new WeakMap();
  const tracer = {
    startSpan(_name, options = {}, ctx = context.active()) {
      const type = options.attributes?.['next.span_type'];
      const started = performance.now();
      const parent = trace.getSpanContext(ctx);
      const spanId = (++id).toString(16).padStart(16, '0');
      const traceId = parent?.traceId ?? spanId.padStart(32, '0');
      const own = { traceId, spanId, traceFlags: 1 }, span = trace.wrapSpanContext(own);
      const callerId = parent?.isRemote ? parent.spanId : callers.get(parent) ?? null;
      callers.set(own, callerId);
      let error = false, route;
      span.isRecording = () => true;
      span.setStatus = status => { error = status.code === SpanStatusCode.ERROR; return span; };
      span.setAttributes = fields => { route = fields['http.route'] ?? route; return span; };
      span.end = end => {
        if (!types.has(type)) return;
        const ms = typeof end === 'number' && typeof options.startTime === 'number'
          ? end - options.startTime : performance.now() - started;
        emit({ type, traceId, spanId, parentId: parent?.spanId ?? null, callerId, duration_ns: Math.round(ms * 1e6), error }, route);
      };
      return span;
    },
    startActiveSpan(name, options, fn) {
      const span = tracer.startSpan(name, options);
      return context.with(trace.setSpan(context.active(), span), () => fn(span));
    },
  };
  trace.setGlobalTracerProvider({ getTracer: () => tracer });
}
