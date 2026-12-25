import { ViewChild, ElementRef } from '@angular/core';
import { loadMaps } from '../../load-maps';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { LocationService } from '../../../core/services/location.service';
import { take } from 'rxjs';
import { Component, Input, Output, EventEmitter, OnChanges, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-navigation-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './navigation-modal.component.html',
  styleUrl: './navigation-modal.component.scss'
})
export class NavigationModalComponent implements OnChanges {
  @Input() isOpen: boolean = false;
  @Input() jobData: any = null;

  @Output() close = new EventEmitter<void>();
  @Output() arrivedAtSite = new EventEmitter<any>();

  private locations = inject(LocationService);
  private sanitizer = inject(DomSanitizer);
  preview?: SafeResourceUrl;
  driving = false;
  customerAddress = '';
  customerPhone = '';
  directionsUrl = '';
  tripUrl = '';
  private requestId = 0;
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('mapHost') host?: ElementRef<HTMLElement>;

  ngOnDestroy(): void { ++this.requestId; }

  ngOnChanges(): void {
    this.host?.nativeElement.replaceChildren();
    this.preview = undefined;
    const id = ++this.requestId;
    if (!this.isOpen || !this.jobData) return;
    const job = this.jobData;
    this.customerAddress = job.pickupAddressText || job.pickupAddress || job.pickupLocation || '';
    this.customerPhone = job.customerPhone || '';

    const point = (lat: unknown, lng: unknown, fallback = '') =>
      lat != null && lng != null && String(lat).trim() && String(lng).trim() &&
      Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 && (Number(lat) || Number(lng))
        ? Number(lat) + ',' + Number(lng) : fallback;
    const pickup = point(job.pickupLatitude ?? job.pickupLat, job.pickupLongitude ?? job.pickupLng, this.customerAddress);
    const dropAddress = job.destinationAddressText || job.dropAddress || job.dropLocation || '';
    const drop = point(job.dropLatitude ?? job.destinationLatitude ?? job.dropLat, job.dropLongitude ?? job.destinationLongitude ?? job.dropLng, dropAddress);
    const stop = point(job.stopLatitude, job.stopLongitude, job.stopAddressText || '');
    this.driving = ['STARTED', 'IN_PROGRESS'].includes(job.status) && !!drop;
    if (this.driving) this.customerAddress = dropAddress;
    const destination = this.driving ? drop : pickup;
    const maps = 'https://www.google.com/maps/dir/?';
    const leg = new URLSearchParams({api: '1', destination, travelmode: 'driving', dir_action: 'navigate'});
    if (this.driving && stop && !job.stopReached) leg.set('waypoints', stop);
    this.directionsUrl = destination ? maps + leg : '';
    const route = new URLSearchParams({origin: pickup, destination: drop});
    if (stop) route.set('waypoints', stop);
    this.tripUrl = pickup && drop ? maps + route + '&api=1&travelmode=driving' : '';
    if (!destination) return;
    this.locations.getMapKey().pipe(take(1)).subscribe({
      next: async key => {
        if (!key || id !== this.requestId) return;
        const query = this.tripUrl ? route : new URLSearchParams({q: destination});
        query.set('key', key);
        if (pickup && drop) {
          try {
            await loadMaps(key);
            if (id !== this.requestId) return;
            const maps = (window as any).google.maps;
            const result = await new maps.DirectionsService().route({
              origin: pickup, destination: drop, travelMode: 'DRIVING',
              waypoints: stop ? [{ location: stop }] : []
            });
            if (id !== this.requestId || !this.host) return;
            const map = new maps.Map(this.host.nativeElement, {
              disableDefaultUI: true, gestureHandling: 'greedy'
            });
            new maps.DirectionsRenderer({ map, directions: result });
            return;
          } catch {
            // Keep the embed available for deployments without Directions access.
            if (id !== this.requestId) return;
          }
        }
        this.preview = this.sanitizer.bypassSecurityTrustResourceUrl(
          'https://www.google.com/maps/embed/v1/' + (this.tripUrl ? 'directions' : 'place') + '?' + query);
        this.cdr.markForCheck();
      }, error: () => { /* External navigation remains available. */ }
    });
  }

  onCallCustomer(): void {
    window.location.href = `tel:${this.customerPhone}`;
  }

  onArrivedClick(): void {
    this.arrivedAtSite.emit(this.jobData);
  }

  onCloseClick(): void {
    this.close.emit();
  }
}
