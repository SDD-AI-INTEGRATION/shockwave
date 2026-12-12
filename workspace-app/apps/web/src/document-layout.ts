import { defaultLayout, type DocumentLayout } from '../../../packages/shared/document-layout';

export function paperLayout(layout:DocumentLayout={...defaultLayout,size:10},landscape=false){
  return {
    'data-page-margin':layout.margin,
    'data-page-orientation':landscape?'landscape':'portrait',
    style:{fontFamily:layout.font,fontSize:layout.size+'pt',padding:layout.margin+'mm'},
  };
}
