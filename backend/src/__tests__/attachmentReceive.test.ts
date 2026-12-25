import http from 'http';
import { once } from 'events';
import { AddressInfo } from 'net';
import { Request } from 'express';
import { receiveImage, receiveRawImage } from '../attachments/receive';

// Entre la llegada de la petición y la lectura de la imagen hay consultas: el cliente puede irse antes.
it.each([
  ['a medias', 10],
  ['ya enviada entera', 1000],
])('una subida %s que se corta antes de leerla no espera', async (_name, sent) => {
  const server = http.createServer().listen(0);
  await once(server, 'listening');
  const client = http.request({
    port: (server.address() as AddressInfo).port,
    method: 'PUT',
    headers: { 'Content-Length': 1000 },
  });
  client.on('error', () => undefined);
  client.write(Buffer.alloc(sent));

  const [req] = (await once(server, 'request')) as [Request];
  const closed = new Promise(resolve => req.once('close', resolve));
  setTimeout(() => client.destroy(), 50);
  await closed;

  let timer: NodeJS.Timeout | undefined;
  const waiting = new Promise(resolve => {
    timer = setTimeout(resolve, 1000, 'sigue esperando');
  });
  const result = await Promise.race([receiveRawImage(req).catch(error => error), waiting]);
  clearTimeout(timer);
  server.close();

  expect(result).toMatchObject({ code: 'ATTACHMENT_TEMPORARY', status: 503 });
});

// Un JSON lo lee entero `express.json()` antes de llegar aquí: no se ha cortado, es que no trae imagen.
it('una petición ya leída entera por otro no cuenta como cortada', async () => {
  const server = http.createServer().listen(0);
  await once(server, 'listening');
  const client = http.request({ port: (server.address() as AddressInfo).port, method: 'POST' });
  client.on('error', () => undefined);
  client.end('{}');

  const [req] = (await once(server, 'request')) as [Request];
  req.resume();
  await once(req, 'close');

  const result = await receiveImage(req, done => done(null)).catch(error => error);
  client.destroy();
  server.close();

  expect(req.destroyed).toBe(true);
  expect(result).toMatchObject({ code: 'ATTACHMENT_FORMAT' });
});
