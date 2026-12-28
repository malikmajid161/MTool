// @vitest-environment node
import {it,expect} from 'vitest';
import {preview} from '../src/repairPreview';
it('shows the full new-file content that the engine ships, and refuses an old header-only diff',async()=>{
 const full='+ create CHANGELOG.md (3 lines)\n\n# Changelog\n\n## [Unreleased]\n';
 expect(await preview(full,'any-id','C:/demo')).toBe(full);
 expect(await preview('+ create CHANGELOG.md (9 lines)','any-id','C:/demo')).toBeNull();
 expect(await preview('+ fixed','id','C:/demo')).toBe('+ fixed');
});
