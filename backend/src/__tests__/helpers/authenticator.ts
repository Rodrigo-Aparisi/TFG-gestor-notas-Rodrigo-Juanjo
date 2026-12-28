import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'crypto';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';

export const RP_ID = 'localhost';
export const ORIGIN = 'http://localhost:3000';
const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

export interface Ceremony {
  origin?: string;
  rpId?: string;
  verified?: boolean;
  counter?: number;
  userHandle?: string;
}
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest();
const clientData = (type: string, challenge: string, origin: string) =>
  Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

/** Una passkey de verdad, con su clave: firma como lo haría un aparato, bien o mal. */
export function createAuthenticator() {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = pair.publicKey.export({ format: 'jwk' });
  const key = createPrivateKey(pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const rawId = randomBytes(32);
  const id = rawId.toString('base64url');
  let handle = '';
  const authData = (c: Ceremony, flags: number) => {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(c.counter ?? 0);
    const byte = flags | UP | (c.verified === false ? 0 : UV);
    return Buffer.concat([sha256(c.rpId ?? RP_ID), Buffer.from([byte]), counter]);
  };
  return {
    id,
    add(o: PublicKeyCredentialCreationOptionsJSON, c: Ceremony = {}): RegistrationResponseJSON {
      handle = o.user.id;
      const cose = Buffer.concat([
        Buffer.from('a5010203262001215820', 'hex'),
        Buffer.from(jwk.x!, 'base64url'),
        Buffer.from('225820', 'hex'),
        Buffer.from(jwk.y!, 'base64url'),
      ]);
      const data = Buffer.concat([
        authData(c, AT),
        Buffer.alloc(16),
        Buffer.from([0, rawId.length]),
        rawId,
        cose,
      ]);
      const attestation = Buffer.concat([
        Buffer.from([0xa3, 0x63]),
        Buffer.from('fmt'),
        Buffer.from([0x64]),
        Buffer.from('none'),
        Buffer.from([0x67]),
        Buffer.from('attStmt'),
        Buffer.from([0xa0, 0x68]),
        Buffer.from('authData'),
        Buffer.from([0x58, data.length]),
        data,
      ]);
      return {
        id,
        rawId: id,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: clientData('webauthn.create', o.challenge, c.origin ?? ORIGIN).toString(
            'base64url'
          ),
          attestationObject: attestation.toString('base64url'),
          transports: ['internal'],
        },
      };
    },
    enter(o: PublicKeyCredentialRequestOptionsJSON, c: Ceremony = {}): AuthenticationResponseJSON {
      const client = clientData('webauthn.get', o.challenge, c.origin ?? ORIGIN);
      const data = authData(c, 0);
      return {
        id,
        rawId: id,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: client.toString('base64url'),
          authenticatorData: data.toString('base64url'),
          signature: sign('sha256', Buffer.concat([data, sha256(client)]), key).toString(
            'base64url'
          ),
          userHandle: c.userHandle ?? handle,
        },
      };
    },
  };
}
