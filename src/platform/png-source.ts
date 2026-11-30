import type {ImageDocument} from "../contracts/media";
import {assertImageDimensions,MAX_NATIVE_BYTES} from "./image-limits";
type EncodedPng={png:Blob;src:string;width:number;height:number;reading?:Promise<string>};
const sources=new WeakMap<ImageDocument,EncodedPng>();
const matches=(image:ImageDocument,source:EncodedPng)=>source.src===image.src&&source.width===image.width&&source.height===image.height;

/** Keep encoded pixels for immutable native or rendered PNG snapshots. */
export function retainPngSource<T extends ImageDocument>(image:T,png:Blob):T{
 assertImageDimensions(image.width,image.height);
 if(png.type!=="image/png"||png.size!==image.byteSize||png.size>MAX_NATIVE_BYTES)throw new Error("Invalid PNG snapshot.");
 sources.set(image,{png,src:image.src,width:image.width,height:image.height});return image;
}
/** Metadata-only copies share pixels and in-flight reads, without extending URL ownership. */
export function inheritPngSource<T extends ImageDocument>(source:ImageDocument,copy:T):T{
 const pixels=sources.get(source);if(pixels&&matches(source,pixels)&&matches(copy,pixels))sources.set(copy,pixels);return copy;
}
export function readPngSource(image:ImageDocument):Promise<string>|null{
 const source=sources.get(image);if(!source||!matches(image,source))return null;
 if(source.reading)return source.reading;
 const reading=new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve((reader.result as string).slice("data:image/png;base64,".length));
  reader.onerror=reader.onabort=()=>reject(new Error("The original PNG could not be read."));reader.readAsDataURL(source.png);
 });
 source.reading=reading;
 const clear=()=>{if(source.reading===reading)source.reading=undefined;};void reading.then(clear,clear);
 return reading;
}
