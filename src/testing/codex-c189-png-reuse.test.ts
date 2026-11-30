// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {documentFromPayload,originalPngForHistory,rasterizeDocument} from "../platform/native";
import {inheritPngSource,retainPngSource} from "../platform/png-source";

const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQ0bBpAAABxQD5BVCswgAAAABJRU5ErkJggg==";
beforeEach(()=>{vi.stubGlobal("URL",{createObjectURL:vi.fn(()=>"blob:generated"),revokeObjectURL:vi.fn()});});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const source=()=>documentFromPayload({pngBase64:png,width:1,height:1,byteSize:atob(png).length},"Generated.png");

it("reuses native PNG bytes and shares concurrent reads without image decode or canvas allocation",async()=>{
 const image=source(),allocate=vi.spyOn(document,"createElement"),decode=vi.fn().mockRejectedValue(new Error("hidden image cannot decode"));
 vi.stubGlobal("Image",class{decode=decode;});
 const reads=vi.spyOn(FileReader.prototype,"readAsDataURL");
 const results=await Promise.all([rasterizeDocument(image),originalPngForHistory(image),rasterizeDocument(image)]);
 expect(results).toEqual([png,png,png]);expect(reads).toHaveBeenCalledTimes(1);expect(decode).not.toHaveBeenCalled();expect(allocate).not.toHaveBeenCalled();
});

it("a changed source falls back to rasterization and releases the temporary canvas",async()=>{
 const image=source();image.src="blob:edited";
 vi.stubGlobal("Image",class{naturalWidth=1;naturalHeight=1;src="";decode=vi.fn(async()=>{});});
 const canvas={width:0,height:0,getContext:()=>({drawImage:vi.fn()}),toDataURL:()=>"data:image/png;base64,ZWRpdGVk"};
 vi.spyOn(document,"createElement").mockReturnValue(canvas as unknown as HTMLCanvasElement);
 expect(await rasterizeDocument(image)).toBe("ZWRpdGVk");expect(canvas.width).toBe(0);expect(canvas.height).toBe(0);
});

it("failed original reads can be retried without persisting a rejected promise",async()=>{
 const image=source(),read=FileReader.prototype.readAsDataURL;
 vi.spyOn(FileReader.prototype,"readAsDataURL").mockImplementationOnce(function(this:FileReader){queueMicrotask(()=>this.dispatchEvent(new Event("error")));}).mockImplementation(read);
 await expect(rasterizeDocument(image)).rejects.toThrow("original PNG could not be read");
 expect(await rasterizeDocument(image)).toBe(png);
});

it("metadata-only Library handoffs retain PNG bytes for hidden Edit persistence",async()=>{
 const image=source(),copy=inheritPngSource(image,{...image,localId:"saved-image",libraryRequestId:"open-1"});
 vi.stubGlobal("Image",class{constructor(){throw new Error("Browser image decode must not run");}});
 expect(await originalPngForHistory(copy)).toBe(png);
});

it("rendered snapshots preserve their own edited pixels when output identity is restored",async()=>{
 const pixels=Uint8Array.from(atob(png),c=>c.charCodeAt(0)),image=source();
 const rendered=retainPngSource({...image,id:"rendered",src:"blob:rendered"},new Blob([pixels],{type:"image/png"}));
 const output=inheritPngSource(rendered,{...rendered,id:image.id,name:image.name});
 vi.stubGlobal("Image",class{constructor(){throw new Error("Second canvas encode must not run");}});
 expect(await rasterizeDocument(output)).toBe(png);
});
