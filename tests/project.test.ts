import {describe,it,expect} from 'vitest';
import {createProject,makeClip,addClip} from '../src/model';
import {validateProject} from '../src/projectValidation';
describe('project archive validation',()=>{
 it('accepts a valid version-one project with Arabic text',()=>{let p=createProject('مشروع');p=addClip(p,{...makeClip('text','',0,4),text:'مرحبًا'});expect(validateProject(JSON.parse(JSON.stringify(p))).name).toBe('مشروع');});
 it('rejects invalid media references and numeric properties',()=>{const p=createProject();const c=makeClip('video',p.tracks[0].id,0,3);expect(()=>validateProject({...p,clips:[c]})).toThrow('clip source');expect(()=>validateProject({...p,width:Infinity})).toThrow('metadata');});
});
