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
  locating = false;
  private requestId = 0;
  private cdr = inject(ChangeDetectorRef);

  ngOnChanges(): void {
    this.preview = undefined;
    const id = ++this.requestId;
    if (!this.isOpen || !this.jobData) return;
    const job = this.jobData;
    this.customerAddress = job.pickupAddressText || job.pickupAddress || job.pickupLocation || '';
    this.customerPhone = job.customerPhone || '';
    this.driving = ['STARTED','IN_PROGRESS'].includes(job.status) && !!(job.dropLatitude || job.destinationAddressText || job.dropAddress || job.dropLocation);
    if (this.driving) this.customerAddress = job.destinationAddressText || job.dropAddress || job.dropLocation || '';
    const lat = this.driving ? job.dropLatitude : job.pickupLatitude ?? job.pickupLat;
    const lng = this.driving ? job.dropLongitude : job.pickupLongitude ?? job.pickupLng;
    const destination = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      && (+lat !== 0 || +lng !== 0) ? lat + ',' + lng : this.customerAddress;
    this.directionsUrl = '';
    this.locating = false;
    if (!destination) return;
    const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving', dir_action: 'navigate' });
    if (this.driving && job.stopLatitude != null && job.stopLongitude != null && !job.stopReached) {
      params.set('waypoints', job.stopLatitude + ',' + job.stopLongitude);
    }
    const finish = (position?: GeolocationPosition) => {
      if (id !== this.requestId) return;
      if (position) params.set('origin', position.coords.latitude + ',' + position.coords.longitude);
      this.locations.getMapKey().pipe(take(1)).subscribe({
        next: key => {
          if (!key || id !== this.requestId) return;
          const origin = params.get('origin');
          const query = new URLSearchParams({key});
          if (origin) {
            query.set('origin', origin);
            query.set('destination', destination);
            if (params.has('waypoints')) query.set('waypoints', params.get('waypoints')!);
          } else query.set('q', destination);
          this.preview = this.sanitizer.bypassSecurityTrustResourceUrl(
            'https://www.google.com/maps/embed/v1/' + (origin ? 'directions' : 'place') + '?' + query);
          this.cdr.markForCheck();
        }, error: () => { /* External navigation remains available. */ }
      });
      this.directionsUrl = 'https://www.google.com/maps/dir/?' + params.toString();
      this.locating = false;
      this.cdr.markForCheck();
    };
    this.locating = true;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(finish, () => finish(),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 });
    } else finish();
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
