// @vitest-environment node
import {it,expect} from 'vitest';
import {preview} from '../src/repairPreview';
it('binds a starter preview to its exact saved plan and refuses stale summaries',async()=>{
 const diff='+ create CHANGELOG.md (9 lines)';
 expect(await preview(diff,'e50d5d194dbc14cd','C:/demo')).toContain('## [Unreleased]');
 expect(await preview(diff,'bad-plan','C:/demo')).toBeNull();
 expect(await preview('+ fixed','id','C:/demo')).toBe('+ fixed');
});
