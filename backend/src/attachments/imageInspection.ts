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
 try {
  let sig='';
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255) sig='jpeg';
  else if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) sig='png';
  else if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP') sig='webp';
  else if(['GIF87a','GIF89a'].includes(b.toString('ascii',0,6))) sig='gif';
  if(!sig){ r.category='no_admitido'; process.stdout.write(JSON.stringify(r)); return; }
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
  if(animated){r.category='animacion';process.stdout.write(JSON.stringify(r));return;}
  const m=await sharp(b,{limitInputPixels:false,animated:true,failOn:'warning'}).metadata();
  if(m.format!==sig) throw Error();
  r.width=m.width||0;r.height=m.pageHeight||m.height||0;
  r.metadata=!!(m.exif||m.icc||m.iptc||m.xmp||m.orientation);
  r.overPixels=r.width*r.height>24000000;
  r.overDimension=r.width>8192||r.height>8192;
  if((m.pages||1)>1){r.category='animacion';process.stdout.write(JSON.stringify(r));return;}
  if(r.overPixels||r.overDimension){r.category=sig;process.stdout.write(JSON.stringify(r));return;}
  const target=sig==='gif'?'png':sig;
  const {data,info}=await sharp(b,{limitInputPixels:24000000,failOn:'warning',sequentialRead:true})
    .rotate().toFormat(target).toBuffer({resolveWithObject:true});
  const out=await sharp(data).metadata();
  r.category=sig;r.width=info.width;r.height=info.height;r.outputFormat=target;
  r.outputBytes=data.length;r.overOutput=data.length>10485760;
  r.outputMetadata=!!(out.exif||out.icc||out.iptc||out.xmp||out.orientation)||data.includes(Buffer.from('B10_METADATA_MARKER'));
  if(out.hasAlpha){const stats=await sharp(data).stats();r.transparent=stats.channels[stats.channels.length-1].min<255;}
 } catch { r.category='corrupto'; }
 process.stdout.write(JSON.stringify(r));
});`;
let active = false;
const waiting: Array<() => void> = [];
export async function inspectImage(input: Buffer, timeoutMs = 5000): Promise<Inspection> {
  if (input.length > 26214400 || waiting.length >= 8) {
    return empty(input.length, 'limite_recursos');
  }
  if (active) {
    await new Promise<void>(resolve => waiting.push(resolve));
  }
  active = true;
  try {
    return await new Promise<Inspection>(resolve => {
      const child = spawn(process.execPath, ['--max-old-space-size=128', '-e', childCode], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: decoderEnvironment(),
      });
      let text = '',
        failed = false;
      const timer = setTimeout(() => {
        failed = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      child.stdout.on('data', (b: Buffer) => {
        text += b.toString();
        if (text.length > 4096) {
          failed = true;
          child.kill('SIGKILL');
        }
      });
      child.stderr.resume();
      child.stdin.on('error', () => {
        failed = true;
      });
      child.on('error', () => {
        failed = true;
      });
      child.on('close', code => {
        clearTimeout(timer);
        if (failed || code !== 0) {
          resolve(empty(input.length, 'limite_recursos'));
          return;
        }
        try {
          resolve(JSON.parse(text) as Inspection);
        } catch {
          resolve(empty(input.length, 'corrupto'));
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
