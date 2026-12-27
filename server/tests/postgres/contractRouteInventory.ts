import type { Express } from 'express';

type Layer = {
  regexp: RegExp;
  keys: { name: string; optional: boolean }[];
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
};

function registeredPrefix(layer: Layer) {
  const suffix = String.raw`\/?(?=\/|$)`;
  const parameter = String.raw`(?:\/([^/]+?))`;
  if (!layer.regexp.source.startsWith('^') || !layer.regexp.source.endsWith(suffix))
    throw new Error(`Unsupported Express router mount ${layer.regexp}`);
  let prefix = layer.regexp.source.slice(1, -suffix.length);
  for (const key of layer.keys) {
    if (key.optional || typeof key.name !== 'string' || !prefix.includes(parameter))
      throw new Error(`Unsupported Express route parameter in ${layer.regexp}`);
    prefix = prefix.replace(parameter, `/:${key.name}`);
  }
  prefix = prefix.replaceAll(String.raw`\/`, '/');
  if (prefix && !/^\/(?:[:\w-]+\/)*[:\w-]+$/.test(prefix))
    throw new Error(`Unsupported Express router mount ${layer.regexp}`);
  return prefix;
}

/** Express 4 route.path and route.methods are read from the mounted runtime layers. */
export function mountedRoutes(app: Express) {
  const runtime = app as Express & { _router?: { stack: Layer[] } };
  if (!runtime._router) throw new Error('Express app has no installed router');
  const routes: string[] = [];
  function visit(stack: Layer[], prefix: string) {
    for (const layer of stack) {
      if (layer.route) {
        if (typeof layer.route.path !== 'string') throw new Error('New route path grammar requires inventory support');
        const path = prefix + (layer.route.path === '/' && prefix ? '' : layer.route.path);
        for (const [method, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) routes.push(`${method.toUpperCase()} ${path}`);
        }
      } else if (layer.handle.stack) visit(layer.handle.stack, prefix + registeredPrefix(layer));
    }
  }
  visit(runtime._router.stack, '');
  return routes.sort();
}
