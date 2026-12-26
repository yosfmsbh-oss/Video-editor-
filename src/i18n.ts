import {useEditor} from './store';
export function useT(){const lang=useEditor(s=>s.lang);return (en:string,ar:string)=>lang==='ar'?ar:en;}
