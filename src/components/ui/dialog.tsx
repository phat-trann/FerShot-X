import * as DialogPrimitive from "@radix-ui/react-dialog";
import {forwardRef,type ComponentPropsWithoutRef,type ElementRef} from "react";
import {cn} from "../../lib/utils";

export const Dialog=DialogPrimitive.Root;
export const DialogTitle=DialogPrimitive.Title;
/** Radix owns modal focus, Escape, accessibility and focus restoration. */
export const DialogContent=forwardRef<ElementRef<typeof DialogPrimitive.Content>,ComponentPropsWithoutRef<typeof DialogPrimitive.Content>>(function DialogContent({className,...props},ref){
 return <DialogPrimitive.Portal><DialogPrimitive.Overlay className="ui-dialog-overlay"/><DialogPrimitive.Content ref={ref} className={cn("ui-dialog-content",className)} {...props}/></DialogPrimitive.Portal>;
});
