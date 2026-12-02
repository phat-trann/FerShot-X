import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalDraft } from "./contracts/local-draft";
import type { ImageDocument } from "./contracts/media";
import { localCacheAvailable, removeLocalCache, saveLocalDraft } from "./platform/local-cache";

export function useLocalHistory() {
  const [error, setError] = useState("");
  const alive = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const forgotten = useRef(new Set<string>());
  const removed = useRef(new Set<string>());
  const removals = useRef(new Map<string,Promise<void>>());
  const dirty=useRef(new Set<string>()),editGenerations=useRef(new Map<string,number>()),savedRevisions=useRef(new Map<string,string>());
  const activeVersions=useRef(new Map<string,string>());
  const activate=useCallback((image:ImageDocument)=>{const id=image.localId??image.id;if(activeVersions.current.get(id)!==image.id)forgotten.current.delete(id);activeVersions.current.set(id,image.id);},[]);
  const savedPixels = useRef(new Map<string,string>());
  const pending = useRef(new Map<string, Promise<void>>());
  const run = useCallback((operation: () => Promise<void>) => {
    const next = chain.current.then(operation).catch(error => {
      if (alive.current) setError("Local history could not be updated. Your original files are unchanged. Retry history to check stored copies.");
      if(error instanceof Error)throw error;
      const message=error&&typeof error==="object"&&"message"in error&&typeof error.message==="string"?error.message:"Local draft could not be saved.";
      throw new Error(message);
    });
    chain.current = next.catch(()=>{});
    return next;
  }, []);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const revisions=useRef(new Map<string,number>());
  const snapshots=useRef(new Map<string,{src:string;name:string;draft:LocalDraft}>());
  const markEdited=useCallback((image:ImageDocument)=>{
    const id=image.localId??image.id;activate(image);forgotten.current.delete(id);dirty.current.add(id);editGenerations.current.set(id,(editGenerations.current.get(id)??0)+1);
  },[activate]);
  const remember = useCallback((image: ImageDocument, draft:LocalDraft=image.draft??{schemaVersion:1,width:image.width,height:image.height,annotations:[],advanced:[]}): Promise<void> => {
    const id=image.localId??image.id;
    if(!activeVersions.current.has(id))activeVersions.current.set(id,image.id);
    if(activeVersions.current.get(id)!==image.id)return Promise.resolve();
    if (!localCacheAvailable() || forgotten.current.has(id)) return Promise.resolve();
    dirty.current.add(id);
    const editGeneration=editGenerations.current.get(id);
    const revision=(revisions.current.get(id)??0)+1;revisions.current.set(id,revision);
    const next = run(async () => {
      if (forgotten.current.has(id)||activeVersions.current.get(id)!==image.id||revisions.current.get(id)!==revision) return;
      const previous=snapshots.current.get(id);
      if(previous?.src===image.src&&previous.name===image.name&&previous.draft.width===draft.width&&previous.draft.height===draft.height&&previous.draft.annotations===draft.annotations&&previous.draft.advanced===draft.advanced){if(editGenerations.current.get(id)===editGeneration)dirty.current.delete(id);return;}
      const saved=await saveLocalDraft(image,draft,savedPixels.current.get(id)!==image.src).catch(error=>{savedPixels.current.delete(id);snapshots.current.delete(id);throw error;});
      savedPixels.current.set(id,image.src);
      snapshots.current.set(id,{src:image.src,name:image.name,draft});
      if(saved?.sourceRevision)savedRevisions.current.set(id,saved.sourceRevision);
      if(revisions.current.get(id)===revision&&editGenerations.current.get(id)===editGeneration)dirty.current.delete(id);
      if(alive.current)setError("");
    });
    pending.current.set(id, next);
    void next.then(() => { if (pending.current.get(id) === next) pending.current.delete(id); },()=>{if(pending.current.get(id)===next)pending.current.delete(id);});
    return (async()=>{let waiting=next;for(;;){await waiting;const latest=pending.current.get(id);if(!latest||latest===waiting)return;waiting=latest;}})();
  }, [run]);
  const forget = useCallback((id: string,sourceRevision?:string|null) => {
    if(!sourceRevision)return Promise.resolve();
    const key=`${id}:${sourceRevision}`;
    if(removed.current.has(key)||dirty.current.has(id))return Promise.resolve();
    const existing=removals.current.get(key);if(existing)return existing;
    const next=run(async () => {
      if(dirty.current.has(id)||savedRevisions.current.has(id)&&savedRevisions.current.get(id)!==sourceRevision)return;
      const generation=editGenerations.current.get(id);
      if(!localCacheAvailable())return;
      const deleted=await removeLocalCache(id,sourceRevision);
      // Settled either way: false means the entry is already gone or holds a newer revision, so never re-ask for this key.
      removed.current.add(key);
      if (deleted) {
        savedPixels.current.delete(id);snapshots.current.delete(id);savedRevisions.current.delete(id);
        if(!dirty.current.has(id)&&editGenerations.current.get(id)===generation)forgotten.current.add(id);
      }
    });
    removals.current.set(key,next);
    void next.then(()=>{if(removals.current.get(key)===next)removals.current.delete(key);},()=>{if(removals.current.get(key)===next)removals.current.delete(key);});
    return next;
  }, [run]);
  const release=useCallback((image:ImageDocument)=>{const id=image.localId??image.id;if(pending.current.has(id)||activeVersions.current.get(id)!==image.id)return;activeVersions.current.delete(id);savedPixels.current.delete(id);snapshots.current.delete(id);revisions.current.delete(id);dirty.current.delete(id);editGenerations.current.delete(id);savedRevisions.current.delete(id);},[]);
  return {error,remember,activate,markEdited,forget,release,pending:(id:string)=>pending.current.get(id)??Promise.resolve()};
}
