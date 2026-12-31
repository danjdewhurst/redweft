import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { cookies, draftMode } from 'next/headers';
import { access, editor } from '../../session';

const policy = { 'Cache-Control': 'private, no-store' };

export async function POST(request, { params }) {
  const { action } = await params;
  const host = '127.0.0.1:' + process.env.PORT;
  const denied = () => new Response(null, { status: 403, headers: policy });
  if (request.headers.get('host') !== host || request.headers.get('origin') !== 'http://' + host || !await editor()) return denied();

  const mode = await draftMode();
  if (action === 'enable') {
    const grant = access();
    if (!grant) return denied();
    writeFileSync('next-grant.json', JSON.stringify(grant));
    renameSync('next-grant.json', 'grant.json');
    mode.enable();
  } else if (action === 'disable' || action === 'sign-out') {
    rmSync('grant.json', { force: true });
    mode.disable();
    if (action === 'sign-out') {
      rmSync('session', { force: true });
      (await cookies()).set('fixture', '', { path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge: 0 });
    }
  } else {
    return new Response(null, { status: 404, headers: policy });
  }
  return new Response(null, { status: 303, headers: { ...policy, Location: '/marsh/' } });
}
