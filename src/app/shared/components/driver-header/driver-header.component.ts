import { Component, Input, Output, EventEmitter, inject, OnChanges, OnInit, ChangeDetectorRef, signal, SimpleChanges, NgZone } from '@angular/core';
import { LocationService } from '../../../core/services/location.service';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { NotificationService } from '../../../core/services/notification.service';
import { ThemeService } from '../../../core/services/theme.service';
import { AuthService } from '../../../core/services/auth.service';
import { LogoutModalComponent } from '../logout-modal/logout-modal.component';

@Component({
  selector: 'app-driver-header',
  standalone: true,
  imports: [CommonModule, RouterModule, LogoutModalComponent],
  templateUrl: './driver-header.component.html',
  styleUrl: './driver-header.component.scss'
})
export class DriverHeaderComponent implements OnInit, OnChanges {
  private cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  private locationService = inject(LocationService);
  detectedLocation = signal<string>('');

  // Plain boolean — updated via zone.run() to guarantee in-zone CD
  onlineStatus: boolean = false;

  @Input() driverName: string = '';
  @Input() locationName: string = '';
  @Input() isOnline: boolean = false;
  @Input() isPendingVerification: boolean = false;
  @Output() onlineToggle = new EventEmitter<boolean>();
  @Output() locationClick = new EventEmitter<void>();

  ngOnInit(): void {
    const stored = this.locationService.getStoredLocation();
    if (stored?.address) {
      this.detectedLocation.set(stored.address);
    }
    this.locationService.autoDetectLocation().then(res => {
      if (res && res.address && !res.isOff) {
        this.zone.run(() => {
          this.detectedLocation.set(res.address);
          this.locationName = res.address;
          this.cdr.detectChanges();
        });
      }
    }).catch(() => { });
  }

  // No detectChanges() here: ngOnChanges already runs inside a CD cycle,
  // calling it re-entrantly aborts the binding pass and leaves the view half-updated
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isOnline']) {
      this.onlineStatus = this.isOnline;
    }
  }

  notificationService = inject(NotificationService);
  themeService = inject(ThemeService);
  authService = inject(AuthService);
  router = inject(Router);

  showLogoutModal: boolean = false;

  onLogout(): void {
    this.showLogoutModal = true;
  }

  cancelLogout(): void {
    this.showLogoutModal = false;
  }

  confirmLogout(): void {
    this.showLogoutModal = false;
    this.authService.logout().subscribe({
      next: () => this.router.navigate(['/auth']),
      error: () => {
        this.authService.clearSession();
        this.router.navigate(['/auth']);
      }
    });
  }

  onToggleOnline(): void {
    this.zone.run(() => {
      if (this.isPendingVerification) {
        this.onlineStatus = false;
        this.onlineToggle.emit(true);
        this.cdr.markForCheck();
        return;
      }
      const newState = !this.onlineStatus;
      this.onlineStatus = newState;
      this.onlineToggle.emit(newState);
      this.cdr.markForCheck();
    });
  }

  toggleTheme(): void {
    const current = this.themeService.themeMode();
    if (current === 'LIGHT') this.themeService.setThemeMode('DARK');
    else if (current === 'DARK') this.themeService.setThemeMode('SYSTEM');
    else this.themeService.setThemeMode('LIGHT');
  }
}
