export const hosted = import.meta.env.MODE === 'hosted';
export function destination(path:string, web=hosted){
  if(!web)return path;
  return /^\?(projects|site(#live-watch)?|tools|activity|trace|investigation|recipes)$/.test(path)
    ? 'http://127.0.0.1:4317/'+path : '/';
}
