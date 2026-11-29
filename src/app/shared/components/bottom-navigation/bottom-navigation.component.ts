import { Component, inject, OnInit, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { DriverService } from '../../../core/services/driver.service';
import { PaymentService } from '../../../core/services/payment.service';
import { VerificationModalComponent } from '../verification-modal/verification-modal.component';

@Component({
  selector: 'app-bottom-navigation',
  standalone: true,
  imports: [CommonModule, RouterModule, VerificationModalComponent],
  templateUrl: './bottom-navigation.component.html',
  styleUrl: './bottom-navigation.component.scss'
})
export class BottomNavigationComponent implements OnInit {
  driverService = inject(DriverService);
  paymentService = inject(PaymentService);
  router = inject(Router);
  platformId = inject(PLATFORM_ID);

  isPendingVerification: boolean = false;
  isFleetDriver: boolean = false;
  showVerificationModal: boolean = false;
  supportPhone: string = '+91 98765 43210';
  supportEmail: string = 'support@rentron.in';

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      const savedRole = localStorage.getItem('selectedRole');
      const savedOpType = localStorage.getItem('operationType');
      if (savedRole === 'FLEET_OWNER' || savedOpType === 'FLEET') {
        this.isFleetDriver = true;
      }
    }

    this.driverService.getProfile().subscribe({
      next: (res) => {
        const profile = (res && res.success && res.data) ? res.data : (res && res.phone ? res : null);
        if (profile) {
          const status = (profile.status || '').toUpperCase();
          this.isPendingVerification = (status === 'PENDING_VERIFICATION' || status === 'DRAFT');
          if (profile.operationType === 'FLEET' || profile.role === 'FLEET_OWNER') {
            this.isFleetDriver = true;
          }
        }
      }
    });

    this.loadSupportSettings();
  }

  loadSupportSettings(): void {
    this.paymentService.getBookingSettings().subscribe({
      next: (res) => {
        if (res?.data?.supportPhone) this.supportPhone = res.data.supportPhone;
        if (res?.data?.supportEmail) this.supportEmail = res.data.supportEmail;
      },
      error: () => {}
    });
  }

  onNavClick(event: Event, targetPath: string): void {
    if (this.isPendingVerification && (targetPath === '/jobs' || targetPath === '/earnings')) {
      event.preventDefault();
      event.stopPropagation();
      this.showVerificationModal = true;
      return;
    }
  }
}
