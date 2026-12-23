import { createPasswordAttempts } from '../services/passwordAttempts';

const env = { RATE_LIMIT_LOGIN_MAX: '3', RATE_LIMIT_LOGIN_MS: '60000' };
const wrong = async () => false;
const right = async () => true;

it('pasado el tope no compara más, ni siquiera la buena, hasta que acaba la ventana', async () => {
  let at = 1000;
  const check = createPasswordAttempts(env, () => at);
  for (let i = 0; i < 3; i++) {
    await expect(check('a', wrong)).resolves.toBe(false);
  }
  at += 20000;
  const compare = jest.fn(right);
  await expect(check('a', compare)).rejects.toMatchObject({
    statusCode: 429,
    code: 'RATE_LIMITED',
    retryAfter: 40,
  });
  expect(compare).not.toHaveBeenCalled();
  await expect(check('b', right)).resolves.toBe(true);
  at += 40000;
  await expect(check('a', right)).resolves.toBe(true);
});

it('acertar no gasta intentos ni borra los fallos', async () => {
  const check = createPasswordAttempts(env, () => 0);
  await check('a', wrong);
  await check('a', wrong);
  for (let i = 0; i < 5; i++) {
    await expect(check('a', right)).resolves.toBe(true);
  }
  await check('a', wrong);
  await expect(check('a', right)).rejects.toMatchObject({ statusCode: 429 });
});

it('muchas a la vez no pasan del tope', async () => {
  const check = createPasswordAttempts(env, () => 0);
  const compare = jest.fn(wrong);
  const all = await Promise.allSettled(Array.from({ length: 10 }, () => check('a', compare)));
  expect(compare).toHaveBeenCalledTimes(3);
  expect(all.filter(({ status }) => status === 'rejected')).toHaveLength(7);
});
