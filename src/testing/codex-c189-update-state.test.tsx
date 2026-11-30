// @vitest-environment jsdom
import {act,render,screen,waitFor} from "@testing-library/react";
import {beforeEach,expect,it,vi} from "vitest";
import {INITIAL_UPDATE,type UpdateState} from "../features/updater/controller";
import {APP_VERSION} from "../app-info";
const availableVersion=`${Number(APP_VERSION.split(".")[0])+1}.0.0`;
const native=vi.hoisted(()=>({invoke:vi.fn(),listen:vi.fn()}));
vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>true}));
vi.mock("../platform/ipc",()=>({invoke:native.invoke}));
vi.mock("@tauri-apps/api/event",()=>({listen:native.listen}));
import {UpdateSettings} from "../features/updater/Updater";
beforeEach(()=>{native.invoke.mockReset();native.listen.mockReset();});

it("a delayed initial snapshot never replaces newer update events",async()=>{
 let receive!:(event:{payload:UpdateState})=>void,resolve!:(value:UpdateState)=>void;
 native.listen.mockImplementation(async(_event:string,handler:typeof receive)=>{receive=handler;return()=>{};});
 native.invoke.mockImplementation(()=>new Promise<UpdateState>(done=>{resolve=done;}));
 render(<UpdateSettings/>);await waitFor(()=>expect(native.invoke).toHaveBeenCalledWith("read_update_state"));
 await act(async()=>receive({payload:{...INITIAL_UPDATE,phase:"available",availableVersion}}));
 expect(screen.getByText(availableVersion)).toBeInTheDocument();
 await act(async()=>resolve({...INITIAL_UPDATE,phase:"current"}));
 expect(screen.getByText(availableVersion)).toBeInTheDocument();
});

it("loads the initial snapshot when no event has arrived and unsubscribes",async()=>{
 const off=vi.fn();native.listen.mockResolvedValue(off);native.invoke.mockResolvedValue({...INITIAL_UPDATE,phase:"available",availableVersion});
 const view=render(<UpdateSettings/>);expect(await screen.findByText(availableVersion)).toBeInTheDocument();view.unmount();expect(off).toHaveBeenCalledTimes(1);
});
