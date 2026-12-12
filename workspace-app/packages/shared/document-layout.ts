import { z } from 'zod';

export const documentLayoutSchema=z.object({
  font:z.enum(['Arial','Georgia','Times New Roman']),
  size:z.number().int().min(9).max(16),
  margin:z.number().int().min(10).max(25),
  showLogo:z.boolean(),
});
export type DocumentLayout=z.infer<typeof documentLayoutSchema>;
export const defaultLayout:DocumentLayout={font:'Arial',size:11,margin:15,showLogo:true};
