// @vitest-environment jsdom
import {act,renderHook} from "@testing-library/react";
import {beforeEach,describe,expect,it,vi} from "vitest";
const api=vi.hoisted(()=>({remove:vi.fn(),list:vi.fn(),save:vi.fn()}));
vi.mock("../platform/local-cache",()=>({localCacheAvailable:()=>true,listLocalCache:api.list,removeLocalCache:api.remove,saveLocalDraft:api.save}));
import {useLocalHistory} from "../Workspace.local-cache";
beforeEach(()=>{api.remove.mockReset().mockResolvedValue(true);api.list.mockReset().mockResolvedValue([]);api.save.mockReset().mockResolvedValue({});});
describe("successful upload cache removal",()=>{
 it("coalesces simultaneous removals and skips already completed IDs",async()=>{
  const {result}=renderHook(()=>useLocalHistory());await act(async()=>{await Promise.all([result.current.forget("uploaded","uploaded-revision"),result.current.forget("uploaded","uploaded-revision")]);});await act(async()=>{await result.current.forget("uploaded","uploaded-revision");});expect(api.remove).toHaveBeenCalledTimes(1);
 });
 it("does not re-ask native for an entry that is already gone or newer",async()=>{
  api.remove.mockResolvedValue(false);const {result}=renderHook(()=>useLocalHistory());for(let i=0;i<3;i++)await act(async()=>{await result.current.forget("old-upload","old-revision");});expect(api.remove).toHaveBeenCalledTimes(1);
 });
 it("allows a failed removal to retry on a later queue update",async()=>{
  api.remove.mockRejectedValueOnce(new Error("synthetic cache busy"));const {result}=renderHook(()=>useLocalHistory());await act(async()=>{await expect(result.current.forget("uploaded","uploaded-revision")).rejects.toThrow("synthetic cache busy");});expect(result.current.error).toContain("Local history");await act(async()=>{await result.current.forget("uploaded","uploaded-revision");});expect(api.remove).toHaveBeenCalledTimes(2);
 });
});


const image={id:"image",name:"Synthetic.png",src:"blob:synthetic",width:20,height:20,byteSize:40,mimeType:"image/png" as const};
const draft={schemaVersion:1 as const,width:20,height:20,annotations:[],advanced:[]};
it("Edit no longer lists Local history on mount or periodically",async()=>{vi.useFakeTimers();try{const {unmount}=renderHook(()=>useLocalHistory());await act(async()=>{vi.advanceTimersByTime(120000);});expect(api.list).not.toHaveBeenCalled();unmount();}finally{vi.useRealTimers();}});
it("coalesces superseded queued drafts, skips unchanged saves and retains pixel identity",async()=>{const {result}=renderHook(()=>useLocalHistory());const latest={...draft,advanced:[]};await act(async()=>{await Promise.all([result.current.remember(image,draft),result.current.remember(image,latest)]);});expect(api.save).toHaveBeenCalledTimes(1);expect(api.save).toHaveBeenLastCalledWith(image,latest,true);await act(async()=>{await result.current.remember(image,{...latest});});expect(api.save).toHaveBeenCalledTimes(1);const edited={...latest,advanced:[]};await act(async()=>{await result.current.remember(image,edited);});expect(api.save).toHaveBeenLastCalledWith(image,edited,false);expect(api.save).toHaveBeenCalledTimes(2);});
it("failed draft writes remain retryable and retry their missing pixels",async()=>{api.save.mockRejectedValueOnce(new Error("synthetic disk error"));const {result}=renderHook(()=>useLocalHistory());await act(async()=>{await expect(result.current.remember(image,draft)).rejects.toThrow("synthetic disk error");});expect(result.current.error).toContain("Local history");await act(async()=>{await result.current.remember(image,draft);});expect(api.save).toHaveBeenCalledTimes(2);expect(api.save).toHaveBeenLastCalledWith(image,draft,true);expect(result.current.error).toBe("");});


it("an awaited superseded save still waits for the latest queued draft to finish",async()=>{let release:()=>void=()=>{};api.save.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));const {result}=renderHook(()=>useLocalHistory());let firstDone=false;const first=result.current.remember(image,draft).then(()=>{firstDone=true;});const latest=result.current.remember(image,{...draft,advanced:[]});await act(async()=>{await Promise.resolve();await Promise.resolve();});expect(api.save).toHaveBeenCalledTimes(1);expect(firstDone).toBe(false);await act(async()=>{release();await Promise.all([first,latest]);});expect(firstDone).toBe(true);});

it("old uploads cannot remove a newer committed draft or a legacy row without a snapshot",async()=>{
 api.save.mockResolvedValue({sourceRevision:"new-revision"});const {result}=renderHook(()=>useLocalHistory());
 await act(async()=>{await result.current.remember(image,draft);await result.current.forget(image.id,"old-revision");await result.current.forget(image.id);});
 expect(api.remove).not.toHaveBeenCalled();
});

it("unsaved user edits protect Local before the autosave debounce fires",async()=>{
 api.save.mockResolvedValue({sourceRevision:"uploaded-revision"});const {result}=renderHook(()=>useLocalHistory());
 await act(async()=>{await result.current.remember(image,draft);result.current.markEdited(image);await result.current.forget(image.id,"uploaded-revision");});
 expect(api.remove).not.toHaveBeenCalled();
});

it("edits arriving during removal recreate their original pixels and remain saveable",async()=>{
 let complete!:(removed:boolean)=>void;api.remove.mockImplementationOnce(()=>new Promise<boolean>(done=>{complete=done;}));
 api.save.mockResolvedValueOnce({sourceRevision:"uploaded-revision"}).mockResolvedValue({sourceRevision:"new-revision"});
 const {result}=renderHook(()=>useLocalHistory());await act(async()=>{await result.current.remember(image,draft);});
 const deletion=result.current.forget(image.id,"uploaded-revision");await act(async()=>{await Promise.resolve();await Promise.resolve();});
 expect(api.remove).toHaveBeenCalledWith(image.id,"uploaded-revision");
 result.current.markEdited(image);await act(async()=>{complete(true);await deletion;await result.current.remember(image,{...draft,advanced:[]});});
 expect(api.save).toHaveBeenLastCalledWith(image,expect.anything(),true);
});

it("an uploaded active image can be edited again without its old cleanup tombstone discarding edits",async()=>{
 api.save.mockResolvedValue({sourceRevision:"uploaded-revision"});const {result}=renderHook(()=>useLocalHistory());
 await act(async()=>{await result.current.remember(image,draft);await result.current.forget(image.id,"uploaded-revision");});
 result.current.markEdited(image);const edited={...draft,advanced:[]};await act(async()=>{await result.current.remember(image,edited);});
 expect(api.save).toHaveBeenLastCalledWith(image,edited,true);expect(api.save).toHaveBeenCalledTimes(2);
});
