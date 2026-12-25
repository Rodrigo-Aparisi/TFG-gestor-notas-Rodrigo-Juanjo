import http from 'http';
import { once } from 'events';
import { AddressInfo } from 'net';
import { Request } from 'express';
import { receiveRawImage } from '../attachments/receive';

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
