import { Component, inject, Input, Output, EventEmitter, ElementRef, ViewChild, ChangeDetectorRef, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { timeout, Subscription, firstValueFrom, timer } from 'rxjs';
import { LocationService } from '../../core/services/location.service';
import { environment } from '../../../environments/environment';

interface Detail {
  operator: {id:number; operator:string; phone:string; name:string; registration:string; vehicleClass:string;
    online:boolean; liveJob?:number; trips:number; earnings:number; latitude:number|null; longitude:number|null};
  minutes:number; rating:number; gpsTime:string; targetLat:number|null; targetLng:number|null;
  jobs:{id:number; status:string; created:string; paid:number}[];
}

let loading: Promise<void> | undefined;
async function loadMaps(key:string) {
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

@Component({
  selector:'app-fleet-operator', standalone:true, imports:[CommonModule],
  templateUrl:'./fleet-operator.html', styleUrl:'./fleet-operator.scss'
})
export class FleetOperatorComponent implements OnInit, OnDestroy {
  @Input({required:true}) vehicle!:number;
  @Input() startLive=false;
  @Output() closeView=new EventEmitter<void>();
  @ViewChild('mapBox',{static:true}) box!:ElementRef<HTMLElement>;
  private http=inject(HttpClient);
  private location=inject(LocationService);
  private cd=inject(ChangeDetectorRef);
  private request?:Subscription;
  private clock?:Subscription;
  private map:any;
  private marker:any;
  private target:any;
  private version=0;
  data?:Detail;
  screen:'profile'|'jobs'|'live'='profile';
  error='';
  mapError=false;
  ngOnInit(){
    if(this.startLive) this.screen='live';
    this.clock=timer(0,10000).subscribe(()=>{
      if(!document.hidden && (this.screen==='live' || !this.request)) this.refresh();
    });
  }
  refresh(){
    if(this.request && !this.request.closed) return;
    this.request=this.http.get<Detail>(environment.serverApi+'/api/v1/vehicles/fleet/'+this.vehicle+'/operator').pipe(timeout(9000)).subscribe({
      next:data=>{
        this.error='';
        this.data=data;
        this.cd.detectChanges();
        this.draw();
      },
      error:e=>{
        this.version++;
        this.data=undefined;
        this.error=e.status===404?'This assignment is no longer available.':'Unable to refresh operator details.';
        if(e.status===404 || e.status===403) this.clock?.unsubscribe();
        this.cd.markForCheck();
      }
    });
  }
  back(){
    if(this.screen==='profile') this.closeView.emit();
    else { this.screen='profile'; this.version++; }
  }
  track(){
    this.screen='live';
    this.cd.detectChanges();
    this.refresh();
  }
  get hasPoint(){
    const op=this.data?.operator;
    return !!op?.liveJob && op.latitude!=null && op.longitude!=null;
  }
  private async draw(){
    const version=++this.version;
    const d=this.data;
    if(this.screen!=='live'||!d||!this.hasPoint) return;
    try{
      if(!this.map) await loadMaps(await firstValueFrom(this.location.getMapKey()));
      if(version!==this.version) return;
      this.mapError=false;
      this.cd.detectChanges();
      const maps=(window as any).google.maps;
      const point={lat:d.operator.latitude,lng:d.operator.longitude};
      if(!this.map){
        this.map=new maps.Map(this.box.nativeElement,{center:point,zoom:16,disableDefaultUI:true,zoomControl:true,gestureHandling:'greedy'});
        this.marker=new maps.Marker({map:this.map,label:'D',title:'Driver'});
        this.target=new maps.Marker({label:'B',title:'Next destination'});
      }
      this.marker.setPosition(point);
      this.map.panTo(point);
      this.target.setMap(null);
      if(d.targetLat!=null && d.targetLng!=null){
        const end={lat:d.targetLat,lng:d.targetLng};
        this.target.setPosition(end);
        this.target.setMap(this.map);
        if(!this.map.getBounds()?.contains(end)) this.map.fitBounds(new maps.LatLngBounds().extend(point).extend(end),48);
      }
    }catch{ if(version===this.version) this.mapError=true; }
    this.cd.markForCheck();
  }
  ngOnDestroy(){
    this.version++;
    this.clock?.unsubscribe();
    this.request?.unsubscribe();
    this.marker?.setMap(null);
    this.target?.setMap(null);
  }
}
