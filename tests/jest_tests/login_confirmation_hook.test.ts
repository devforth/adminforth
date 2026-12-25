import request from 'supertest';
import { admin, app, closeApplication } from './authTestApp';

const hooks = admin.config.auth.beforeLoginConfirmation as any[];

afterAll(async () => {
  await closeApplication();
});

describe('auth.beforeLoginConfirmation', () => {
  it('denies login when a hook answers allowedLogin: false', async () => {
    hooks.push(async () => ({ body: { allowedLogin: false } }));

    const res = await request(app).post('/adminapi/v1/login').send({ username: 'adminforth', password: 'adminforth' });

    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toMatchObject({ allowedLogin: false, error: 'Login is not allowed' });
  });

  it('runs the next hooks after one which redirects and allows the login', async () => {
    hooks.length = 0;
    hooks.push(
      async () => ({ body: { allowedLogin: true, redirectTo: '/welcome' } }),
      async () => ({ body: { allowedLogin: false, redirectTo: '/confirm2fa' } }),
    );

    const res = await request(app).post('/adminapi/v1/login').send({ username: 'adminforth', password: 'adminforth' });

    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toMatchObject({ allowedLogin: false, redirectTo: '/confirm2fa' });
  });

  it('keeps the page of the first hook while the login stays allowed', async () => {
    hooks.length = 0;
    hooks.push(
      async () => ({ body: { allowedLogin: true, redirectTo: '/new-password' } }),
      async () => ({ body: { allowedLogin: true, redirectTo: '/terms' } }),
    );
    const login = () => request(app).post('/adminapi/v1/login').send({ username: 'adminforth', password: 'adminforth' });

    expect((await login()).body).toEqual({ allowedLogin: true, redirectTo: '/new-password' });

    hooks.push(async () => ({ body: { redirectTo: '/confirm2fa' } }));
    const res = await login();
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toEqual({ redirectTo: '/confirm2fa' });
  });
});
