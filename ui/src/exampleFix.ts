import type {HealthProblem} from '../../contracts/health';

/** Rewrites the cited line when the rewrite is mechanical. It is an example to read, never a tested change. */
export function exampleFix(place:HealthProblem['place']) {
  if(!place||place.certainty!=='exact'||!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(place.file))return;
  const now=place.lines?.[place.line-place.first_line];
  if(typeof now!=='string')return;
  const empty=/\bcatch\s*(?:\(\s*([A-Za-z_$][\w$]*)\s*\))?\s*\{\s*\}/g;
  if((now.match(empty)??[]).length!==1)return;
  return {now:now.trim(),then:now.trim().replace(empty,(_,name)=>`catch (${name??'error'}) { console.warn(${name??'error'}); }`)};
}
