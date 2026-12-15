import request from 'supertest';
import { app, closeApplication } from './authTestApp';

afterAll(closeApplication);

describe('login request body', () => {
  it.each([
    { username: null, password: 'adminforth' },
    { username: 123, password: 'adminforth' },
    { username: ['adminforth'], password: 'adminforth' },
    { password: 'adminforth' },
    { username: 'adminforth', password: null },
    { username: 'adminforth', password: { a: 1 } },
    { username: 'adminforth' },
  ])('rejects non-string credentials %j with 400', async (body) => {
    const res = await request(app).post('/adminapi/v1/login').send(body);

    expect(res.status).toEqual(400);
    expect(res.body.error).toEqual('Request body validation failed');
  });
});
