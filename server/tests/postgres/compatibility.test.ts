import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { z } from 'zod';

const source = fileURLToPath(new URL('../../src/', import.meta.url));

function mountedRoutes(file: string, prefix: string): string[] {
  const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, false);
  const imports = new Map<string, string>();
  const routes: string[] = [];
  for (const statement of ast.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause?.name) {
      imports.set(statement.importClause.name.text, statement.moduleSpecifier.text);
    }
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue;
    const { expression, arguments: args } = statement.expression;
    if (!ts.isPropertyAccessExpression(expression) || expression.expression.getText(ast) !== 'router' ||
        !args[0] || !ts.isStringLiteral(args[0])) continue;
    const method = expression.name.text;
    const path = prefix + (args[0].text === '/' ? '' : args[0].text);
    if (method === 'use' && args[1] && ts.isIdentifier(args[1])) {
      const mount = imports.get(args[1].text);
      if (mount && mount.startsWith('.')) {
        const router = resolve(dirname(file), mount.replace(/\.js$/, '.ts'));
        if (/[\\/]routes[\\/]/.test(router)) routes.push(...mountedRoutes(router, path));
      }
    }
    if (['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)) {
      routes.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return routes;
}

const identifier = z.string().regex(/^[a-f0-9]{24}$/i);
const principal = z.object({ id: identifier, name: z.string(), email: z.string().email() }).passthrough();
const session = z.object({ accessToken: z.string().min(1), sessionId: identifier });

// Minimal stable projections, independent of whichever persistence adapter serves a request.
export const compatibility = {
  admin: z.object({ success: z.literal(true), data: session.extend({ admin: principal.extend({ role: z.enum(['admin', 'superadmin']) }) }) }),
  customer: z.object({ success: z.literal(true), data: session.extend({ customer: principal }) }),
  page: z.object({ data: z.array(z.unknown()), page: z.number().int().positive(), limit: z.number().int().positive(),
    total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative() }),
  error: z.object({ success: z.literal(false), message: z.string().min(1), errorCode: z.string().optional() }),
  order: z.object({ _id: identifier, orderNumber: z.string().min(1), total: z.number().finite().nonnegative(),
    createdAt: z.string().datetime() }),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
};

it('audits 69 distinct registered legacy HTTP method/path pairs under the actual app mount', () => {
  const app = readFileSync(resolve(source, 'app.ts'), 'utf8');
  expect(app).toMatch(/app\.use\('\/api', routes\)/);
  const routes = mountedRoutes(resolve(source, 'routes/index.ts'), '/api');
  expect(routes).toHaveLength(69);
  expect(new Set(routes).size).toBe(69);
  expect(routes).toEqual(expect.arrayContaining([
    'GET /api/health', 'GET /api/public/shop/products', 'POST /api/admin/auth/login',
    'POST /api/customer/auth/login', 'POST /api/customer/orders/checkout/recover',
    'GET /api/admin/campaigns/:slug/appointments/:id/ticket.pdf',
  ]));
});

it('holds synthetic customer/admin, identifier, pagination, error, money and date fixtures to legacy shapes', () => {
  const id = '5a0000000000000000000001';
  const user = { id, name: 'Fixture', email: 'fixture@example.invalid' };
  const data = { accessToken: 'opaque-fixture', sessionId: id };
  expect(compatibility.admin.safeParse({ success: true, data: { ...data, admin: { ...user, role: 'admin' } } }).success).toBe(true);
  expect(compatibility.customer.safeParse({ success: true, data: { ...data, customer: user } }).success).toBe(true);
  expect(compatibility.customer.safeParse({ success: true, data: { ...data, admin: user } }).success).toBe(false);
  expect(compatibility.page.safeParse({ data: [user], total: 1, page: 1, limit: 20, totalPages: 1 }).success).toBe(true);
  expect(compatibility.error.safeParse({ success: false, message: 'Invalid fixture', errorCode: 'VALIDATION_ERROR' }).success).toBe(true);
  expect(compatibility.order.safeParse({ _id: id, orderNumber: 'FIXTURE', total: 1200.25, createdAt: '2026-03-07T18:00:00.000Z' }).success).toBe(true);
  expect(compatibility.businessDate.safeParse('2026-03-08').success).toBe(true);
});
