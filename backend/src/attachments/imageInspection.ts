import fs from 'fs';
import { spawn } from 'child_process';
export function decoderEnvironment(): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    VIPS_CONCURRENCY: '1',
    MALLOC_ARENA_MAX: '2',
  };
}
export type ImageCategory =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'animacion'
  | 'no_admitido'
  | 'corrupto'
  | 'limite_recursos';
export interface Inspection {
  category: ImageCategory;
  inputBytes: number;
  outputBytes: number;
  width: number;
  height: number;
  metadata: boolean;
  outputMetadata: boolean;
  outputFormat: string;
  transparent: boolean;
  overInput: boolean;
  overPixels: boolean;
  overDimension: boolean;
  overOutput: boolean;
}
const empty = (bytes: number, category: ImageCategory): Inspection => ({
  category,
  inputBytes: bytes,
  outputBytes: 0,
  width: 0,
  height: 0,
  metadata: false,
  outputMetadata: false,
  outputFormat: '',
  transparent: false,
  overInput: bytes > 10485760,
  overPixels: false,
  overDimension: false,
  overOutput: false,
});
const childCode = String.raw`
const sharp = require('sharp');
sharp.cache(false); sharp.concurrency(1);
const chunks=[]; let bytes=0;
process.stdin.on('data', b=>{ bytes+=b.length; if(bytes>26214400) process.exit(2); chunks.push(b); });
process.stdin.on('end', async()=>{
 const b=Buffer.concat(chunks);
 const r={category:'corrupto',inputBytes:b.length,outputBytes:0,width:0,height:0,metadata:false,
 outputMetadata:false,outputFormat:'',transparent:false,overInput:b.length>10485760,
 overPixels:false,overDimension:false,overOutput:false};
 let canonical=Buffer.alloc(0);
 try {
  let sig='';
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255) sig='jpeg';
  else if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) sig='png';
  else if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP') sig='webp';
  else if(['GIF87a','GIF89a'].includes(b.toString('ascii',0,6))) sig='gif';
  if(!sig){ r.category='no_admitido'; process.stdout.write(JSON.stringify({inspection:r,data:canonical.toString('base64')})); return; }
  let animated=false;
  if(sig==='png') for(let p=8;p+12<=b.length;){
    const n=b.readUInt32BE(p); if(b.toString('ascii',p+4,p+8)==='acTL') animated=true;
    if(n>b.length-p-12) break; p+=n+12;
  }
  if(sig==='webp') for(let p=12;p+8<=b.length;){
    const n=b.readUInt32LE(p+4),kind=b.toString('ascii',p,p+4);
    if(kind==='ANIM'||kind==='ANMF'||(kind==='VP8X'&&(b[p+8]&2))) animated=true;
    if(n>b.length-p-8) break; p+=8+n+(n%2);
  }
  if(animated){r.category='animacion';process.stdout.write(JSON.stringify({inspection:r,data:canonical.toString('base64')}));return;}
  const m=await sharp(b,{limitInputPixels:false,animated:true,failOn:'warning'}).metadata();
  if(m.format!==sig) throw Error();
  r.width=m.width||0;r.height=m.pageHeight||m.height||0;
  r.metadata=!!(m.exif||m.icc||m.iptc||m.xmp||m.orientation);
  r.overPixels=r.width*r.height>24000000;
  r.overDimension=r.width>8192||r.height>8192;
  if((m.pages||1)>1){r.category='animacion';process.stdout.write(JSON.stringify({inspection:r,data:canonical.toString('base64')}));return;}
  if(r.overPixels||r.overDimension){r.category=sig;process.stdout.write(JSON.stringify({inspection:r,data:canonical.toString('base64')}));return;}
  const target=sig==='gif'?'png':sig;
  const {data,info}=await sharp(b,{limitInputPixels:24000000,failOn:'warning',sequentialRead:true})
    .rotate().toFormat(target).toBuffer({resolveWithObject:true});
  const out=await sharp(data).metadata();
  r.category=sig;r.width=info.width;r.height=info.height;r.outputFormat=target;
  r.outputBytes=data.length;r.overOutput=data.length>10485760;
  if(!r.overOutput) canonical=data;
  r.outputMetadata=!!(out.exif||out.icc||out.iptc||out.xmp||out.orientation)||data.includes(Buffer.from('B10_METADATA_MARKER'));
  if(out.hasAlpha){const stats=await sharp(data).stats();r.transparent=stats.channels[stats.channels.length-1].min<255;}
 } catch { r.category='corrupto'; }
 process.stdout.write(JSON.stringify({inspection:r,data:canonical.toString('base64')}));
});`;
export class AttachmentImageError extends Error {
  constructor(public code: 'ATTACHMENT_FORMAT' | 'ATTACHMENT_LIMIT' | 'ATTACHMENT_TEMPORARY') {
    super(code);
  }
}
export function watchDecoderMemory(
  child: import('child_process').ChildProcess,
  exceeded: () => void,
  read = (pid: number) => fs.readFileSync(`/proc/${pid}/status`, 'utf8')
) {
  let exited = child.exitCode !== null || child.signalCode !== null;
  const poll = () => {
    if (exited || !child.pid) {
      return;
    }
    try {
      const rss = Number(read(child.pid).match(/^VmRSS:\s+(\d+)/m)?.[1] || 0);
      if (rss > 262144) {
        exceeded();
      }
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code === 'ENOENT' &&
        (exited || child.exitCode !== null || child.signalCode !== null)
      ) {
        return;
      }
      exceeded();
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  if (!exited) {
    timer = setInterval(poll, 20);
  }
  child.once('exit', () => {
    exited = true;
    stop();
  });
  return { poll, stop };
}
interface Decoded {
  inspection: Inspection;
  data: Buffer;
}
let active = false;
const waiting: Array<() => void> = [];
async function decode(input: Buffer, timeoutMs: number): Promise<Decoded> {
  if (input.length > 26214400 || waiting.length >= 8) {
    throw new AttachmentImageError('ATTACHMENT_TEMPORARY');
  }
  const deadline = Date.now() + timeoutMs;
  if (active) {
    await new Promise<void>((resolve, reject) => {
      const start = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(
        () => {
          const index = waiting.indexOf(start);
          if (index >= 0) {
            waiting.splice(index, 1);
          }
          reject(new AttachmentImageError('ATTACHMENT_TEMPORARY'));
        },
        Math.max(1, deadline - Date.now())
      );
      waiting.push(start);
    });
  }
  active = true;
  try {
    return await new Promise<Decoded>((resolve, reject) => {
      const child = spawn(process.execPath, ['--max-old-space-size=128', '-e', childCode], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: decoderEnvironment(),
      });
      const chunks: Buffer[] = [];
      let length = 0,
        failed = false;
      const kill = () => {
        failed = true;
        child.kill('SIGKILL');
      };
      const timer = setTimeout(kill, Math.max(1, deadline - Date.now()));
      const memory = watchDecoderMemory(child, kill);
      child.stdout.on('data', (b: Buffer) => {
        length += b.length;
        if (length > 14000000) {
          kill();
        } else {
          chunks.push(b);
        }
      });
      child.stderr.resume();
      child.stdin.on('error', kill);
      child.on('error', kill);
      child.on('close', code => {
        clearTimeout(timer);
        memory.stop();
        if (failed || code !== 0) {
          reject(new AttachmentImageError('ATTACHMENT_TEMPORARY'));
          return;
        }
        try {
          const r = JSON.parse(Buffer.concat(chunks).toString()) as {
            inspection: Inspection;
            data: string;
          };
          resolve({ inspection: r.inspection, data: Buffer.from(r.data, 'base64') });
        } catch {
          reject(new AttachmentImageError('ATTACHMENT_FORMAT'));
        }
      });
      child.stdin.end(input);
    });
  } finally {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active = false;
    }
  }
}
export async function inspectImage(input: Buffer, timeoutMs = 5000): Promise<Inspection> {
  try {
    return (await decode(input, timeoutMs)).inspection;
  } catch (e) {
    return empty(
      input.length,
      e instanceof AttachmentImageError && e.code === 'ATTACHMENT_FORMAT'
        ? 'corrupto'
        : 'limite_recursos'
    );
  }
}
export async function recodeImage(
  input: Buffer,
  timeoutMs = 5000,
  outputLimit = 10485760
): Promise<Decoded> {
  if (input.length > 10485760) {
    throw new AttachmentImageError('ATTACHMENT_LIMIT');
  }
  const result = await decode(input, timeoutMs),
    r = result.inspection;
  if (
    r.overInput ||
    r.overOutput ||
    r.overPixels ||
    r.overDimension ||
    result.data.length > Math.min(outputLimit, 10485760)
  ) {
    throw new AttachmentImageError('ATTACHMENT_LIMIT');
  }
  if (
    !['jpeg', 'png', 'webp', 'gif'].includes(r.category) ||
    !result.data.length ||
    r.outputMetadata
  ) {
    throw new AttachmentImageError('ATTACHMENT_FORMAT');
  }
  return result;
}
