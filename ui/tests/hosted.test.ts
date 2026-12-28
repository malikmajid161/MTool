import {it,expect} from 'vitest';
import {destination} from '../src/hosted';
it('only hands known screens to the local workbench',()=>{
  expect(destination('?projects',true)).toBe('http://127.0.0.1:4317/?projects');
  expect(destination('?projects',false)).toBe('?projects');
  expect(destination('?projects&folder=private',true)).toBe('/');
  expect(destination('//other.test',true)).toBe('/');
});
