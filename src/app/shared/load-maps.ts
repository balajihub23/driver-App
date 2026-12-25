let loading: Promise<void> | undefined;
export async function loadMaps(key:string) {
  if ((window as any).google?.maps?.Map) return;
  if (!key) throw Error('Maps unavailable');
  return loading ??= new Promise<void>((resolve,reject)=>{
    const script = document.createElement('script');
    script.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key);
    script.onload=()=>resolve();
    script.onerror=()=>{ loading=undefined; reject(); };
    document.head.appendChild(script);
  });
}
