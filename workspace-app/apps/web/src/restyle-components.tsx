// shadcn/ui-compatible copy-owned primitives; keep native focus/ARIA behavior.
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx,type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';
import type {ComponentPropsWithoutRef} from 'react';

export function cn(...inputs:ClassValue[]){return twMerge(clsx(inputs));}
export const buttonVariants=cva('sw:inline-flex sw:items-center sw:justify-center sw:gap-2 sw:rounded-md sw:whitespace-nowrap sw:text-sm sw:font-medium sw:transition-colors',{
  variants:{variant:{default:'sw:bg-primary sw:text-primary-foreground',outline:'sw:border sw:border-border sw:bg-card sw:text-foreground',ghost:'sw:bg-transparent sw:text-muted-foreground',destructive:'sw:border sw:border-border sw:text-foreground',secondary:'sw:bg-muted sw:text-foreground'},size:{default:'sw:min-h-9 sw:px-3',sm:'sw:min-h-8 sw:px-2',icon:'sw:size-8 sw:p-0'}},
  defaultVariants:{variant:'outline',size:'default'}
});
export type RestyleButtonVariants=VariantProps<typeof buttonVariants>;
export const badgeStyles='sw:inline-flex sw:items-center sw:gap-1 sw:rounded-full sw:text-xs sw:font-medium';
export const inputStyles='sw:rounded-md sw:text-sm sw:transition-colors';
type CardElement='section'|'article'|'div'|'aside'|'fieldset';
type CardProps=ComponentPropsWithoutRef<'section'>&{as?:CardElement;padded?:boolean;layout?:'existing';disabled?:boolean};
export function Card({className,padded=true,as:Element='section',layout,...props}:CardProps){
 return <Element data-ui="card" data-slot="card" data-layout={layout} className={layout==='existing'?className:cn('panel sw:rounded-lg',padded!==false&&'padded',className)} {...props}/>;
}
type CardHeaderProps=ComponentPropsWithoutRef<'header'>&{as?:'header'|'div'|'h2'|'h3'|'h4'|'h5';layout?:'existing'};
export function CardHeader({className,as:Element='header',layout,...props}:CardHeaderProps){
 return <Element data-ui="card-header" data-slot="card-header" data-layout={layout} className={layout==='existing'?className:cn('sw:grid sw:gap-1',className)} {...props}/>;
}
export function CardContent({className,layout,...props}:ComponentPropsWithoutRef<'div'>&{layout?:'existing'}){
 return <div data-ui="card-content" data-slot="card-content" data-layout={layout} className={cn('sw:min-w-0',layout==='existing'&&'card-flow-content',className)} {...props}/>;
}
export function CardFooter({className,as:Element='footer',layout,...props}:ComponentPropsWithoutRef<'footer'>&{as?:'footer'|'div';layout?:'existing'}){
 return <Element data-ui="card-footer" data-slot="card-footer" data-layout={layout} className={layout==='existing'?className:cn('sw:text-muted-foreground sw:text-xs',className)} {...props}/>;
}
export function CardTitle({className,...props}:ComponentPropsWithoutRef<'h3'>){return <h3 data-slot="card-title" className={cn('sw:font-semibold sw:text-base',className)} {...props}/>;}
export function CardDescription({className,...props}:ComponentPropsWithoutRef<'p'>){return <p data-slot="card-description" className={cn('sw:text-muted-foreground sw:text-sm',className)} {...props}/>;}
export function DialogHeader({className,...props}:ComponentPropsWithoutRef<'div'>){return <div data-slot="dialog-header" className={cn('dialog-header',className)} {...props}/>;}
export function DialogContent({className,...props}:ComponentPropsWithoutRef<'div'>){return <div data-slot="dialog-content" className={cn('dialog-content',className)} {...props}/>;}
export function DialogFooter({className,...props}:ComponentPropsWithoutRef<'div'>){return <div data-slot="dialog-footer" className={cn('dialog-actions',className)} {...props}/>;}
export function Skeleton({className,...props}:ComponentPropsWithoutRef<'div'>){return <div data-slot="skeleton" aria-hidden="true" className={cn('skeleton',className)} {...props}/>;}
export const selectStyles=inputStyles;

type SwitchProps=Omit<ComponentPropsWithoutRef<'button'>,'role'|'onChange'|'aria-checked'|'type'>&{checked:boolean;onCheckedChange:(value:boolean)=>void};
export function Switch({checked,onCheckedChange,className,onClick,...props}:SwitchProps){
 return <button {...props} type="button" role="switch" aria-checked={checked} data-slot="switch" data-state={checked?'checked':'unchecked'} className={cn('design-switch',className)} onClick={event=>{onClick?.(event);if(!event.defaultPrevented)onCheckedChange(!checked)}}><span data-slot="switch-thumb" aria-hidden="true"/></button>;
}
export function Tooltip({children,label}:{children:import("react").ReactNode;label:string}){
 return <span className="design-tooltip" data-slot="tooltip-trigger" title={label}>{children}</span>;
}
