// @vitest-environment jsdom
import {act,renderHook} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {useRef} from "react";
import {useVideoPlayback} from "../features/recording/useVideoPlayback";
import type {VideoDraft} from "../features/recording/model";
const draft:VideoDraft={schemaVersion:1,startMs:0,endMs:100000,muted:false,cursorVisible:false,cursorSize:24,clickHighlight:false,highlights:[]};
afterEach(()=>vi.unstubAllGlobals());
function setup(){
 let complete!:()=>void,frame!:FrameRequestCallback;
 vi.stubGlobal("requestAnimationFrame",vi.fn((callback:FrameRequestCallback)=>{frame=callback;return 1;}));vi.stubGlobal("cancelAnimationFrame",vi.fn());
 const node={currentTime:0,paused:true,muted:false,pause:vi.fn(()=>{node.paused=true;}),play:vi.fn(()=>new Promise<void>(done=>{complete=()=>{node.paused=false;done();};}))};
 const view=renderHook(()=>{const ref=useRef(node as unknown as HTMLVideoElement);return useVideoPlayback(draft,ref);});
 return {node,view,complete:()=>complete(),frame:()=>frame(performance.now()+20)};
}
it("issues one play request while media is awaiting readiness across animation frames",async()=>{
 const {node,view,frame,complete}=setup();
 act(()=>view.result.current.toggle());act(()=>frame());act(()=>frame());act(()=>frame());
 expect(node.play).toHaveBeenCalledTimes(1);await act(async()=>complete());
});
it("a delayed play completion cannot resume media after pause",async()=>{
 const {node,view,complete}=setup();act(()=>view.result.current.toggle());act(()=>view.result.current.pause());
 await act(async()=>complete());expect(node.paused).toBe(true);expect(view.result.current.playing).toBe(false);
});
it("a delayed play completion cannot resume media after unmount",async()=>{
 const {node,view,complete}=setup();act(()=>view.result.current.toggle());view.unmount();
 await act(async()=>complete());expect(node.paused).toBe(true);
});
