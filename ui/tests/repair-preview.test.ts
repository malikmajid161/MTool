// @vitest-environment node
import {it,expect} from 'vitest';
import {preview} from '../src/repairPreview';
it('shows the full new-file content that the engine ships, and refuses an old header-only diff',()=>{
 const full='+ create CHANGELOG.md (3 lines)\n\n# Changelog\n\n## [Unreleased]\n';
 expect(preview(full)).toBe(full);
 expect(preview('+ create CHANGELOG.md (9 lines)')).toBeNull();
 expect(preview('+ fixed')).toBe('+ fixed');
});
