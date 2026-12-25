import { DriverService } from '../../core/services/driver.service';
import { BookingAlertsService } from '../../core/services/booking-alerts.service';
import { Component, OnInit, inject, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { BottomNavigationComponent } from '../../shared/components/bottom-navigation/bottom-navigation.component';
import { NavigationModalComponent } from '../../shared/components/navigation-modal/navigation-modal.component';
import { EndJobModalComponent } from '../../shared/components/end-job-modal/end-job-modal.component';
import { BookingService } from '../../core/services/booking.service';
import { LocationService } from '../../core/services/location.service';

export type JobTab = 'ONGOING' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';

@Component({
  selector: 'app-jobs',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    BottomNavigationComponent,
    NavigationModalComponent,
    EndJobModalComponent
  ],
  templateUrl: './jobs.component.html',
  styleUrl: './jobs.component.scss'
})
export class JobsComponent implements OnInit, OnDestroy {
  bookingService = inject(BookingService);
  locationService = inject(LocationService);
  route = inject(ActivatedRoute);
  router = inject(Router);

  activeTab: JobTab = 'ONGOING';
  jobs: any[] = [];
  isLoading: boolean = false;

  selectedJob: any = null;
  asking = false;
  private alerts = inject(BookingAlertsService);
  requestTip(amount:number) {
    const job = this.selectedJob;
    this.asking = true;
    this.bookingService.requestTip(job.id,amount).subscribe({
      next: () => { job.requestedTip = amount; this.asking = false; },
      error: () => { this.asking = false; window.alert('Tip request unavailable. Refresh the booking.'); }
    });
  }
  viewMode: 'DETAILS' | 'ARRIVED' | 'IN_PROGRESS' = 'DETAILS';

  // OTP Verification state
  showOtpDialog: boolean = false;
  otpValue: string = '';
  otpError: string = '';
  isVerifyingOtp: boolean = false;

  elapsedSeconds: number = 0;
  isPaused: boolean = false;
  startedTimeText: string = '';
  private timerInterval: any = null;

  showNavModal: boolean = false;
  showEndJobModal: boolean = false;
  showPaymentModal: boolean = false;
  isProcessingCash: boolean = false;
  isProcessingRazorpay: boolean = false;
  pendingProofUpload: (() => void) | null = null;

  ngOnInit(): void {
    this.loadBookings();
    this.route.queryParams.subscribe(params => {
      if (params['jobId']) {
        const jobId = Number(params['jobId']);
        this.loadJobById(jobId);
      }
    });
  }

  loadBookings(): void {
    this.isLoading = true;
    this.bookingService.getMyJobHistory().subscribe({
      next: (res) => {
        this.isLoading = false;
        if (res && res.success && Array.isArray(res.data)) {
          this.jobs = res.data;
          this.checkActiveJobFromList();
        } else {
          this.jobs = [];
        }
      },
      error: () => {
        this.isLoading = false;
        this.jobs = [];
      }
    });
  }

  loadJobById(jobId: number): void {
    this.bookingService.getBookingById(jobId).subscribe({
      next: (res) => {
        if (res && res.success && res.data) {
          this.selectJob(res.data);
        } else {
          const found = this.jobs.find(j => j.id === jobId);
          if (found) this.selectJob(found);
        }
      },
      error: () => {
        const found = this.jobs.find(j => j.id === jobId);
        if (found) this.selectJob(found);
      }
    });
  }

  private checkActiveJobFromList(): void {
    if (!this.selectedJob) {
      const active = this.jobs.find(j => 
        ['ASSIGNED', 'ACCEPTED', 'DRIVER_ON_THE_WAY', 'ARRIVED', 'STARTED', 'IN_PROGRESS'].includes(j.status)
      );
      if (active) {
        this.selectJob(active);
      }
    }
  }

  filteredJobs(): any[] {
    return this.jobs.filter(j => {
      if (this.activeTab === 'ONGOING') return ['ASSIGNED', 'ACCEPTED', 'DRIVER_ON_THE_WAY', 'ARRIVED', 'STARTED', 'IN_PROGRESS'].includes(j.status);
      if (this.activeTab === 'SCHEDULED') return j.status === 'CONFIRMED' || j.status === 'PENDING' || j.status === 'SEARCHING_DRIVER';
      if (this.activeTab === 'COMPLETED') return j.status === 'COMPLETED';
      if (this.activeTab === 'CANCELLED') return j.status === 'CANCELLED' || j.status === 'REJECTED' || j.status === 'EXPIRED';
      return true;
    });
  }

  private driverApi = inject(DriverService);
  private gpsWatch?: number;
  private sendingGps = false;
  private sentAt = 0;

  private watchTrip(job: any): void {
    if (!navigator.geolocation || this.gpsWatch != null ||
        !['ASSIGNED','ACCEPTED','DRIVER_ON_THE_WAY','ARRIVED','STARTED','IN_PROGRESS'].includes(job.status)) return;
    this.gpsWatch = navigator.geolocation.watchPosition(({coords}) => {
      const trip = [this.selectedJob, ...this.jobs].find(x => x &&
        ['ASSIGNED','ACCEPTED','DRIVER_ON_THE_WAY','ARRIVED','STARTED','IN_PROGRESS'].includes(x.status));
      if (!trip) return;
      const { latitude, longitude, accuracy } = coords;
      if (!trip.stopReached && accuracy <= 100 && ['STARTED','IN_PROGRESS'].includes(trip.status) &&
          trip.stopLatitude != null && trip.stopLongitude != null) {
        const distance = 111195 * Math.hypot(latitude - trip.stopLatitude,
          (longitude - trip.stopLongitude) * Math.cos(latitude * Math.PI / 180));
        const key = 'near-stop-' + trip.id;
        if (distance <= 200 && !sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          trip.nearStop = true;
          navigator.vibrate?.([200,100,200]);
          alert('Approaching stop · ' + (trip.stopAddressText || 'Within 200 m'));
        }
      }
      if (this.sendingGps || Date.now() - this.sentAt < 5000) return;
      this.sentAt = Date.now();
      this.sendingGps = true;
      this.driverApi.updateLocation(latitude, longitude, accuracy).subscribe({
        error: () => this.sendingGps = false, complete: () => this.sendingGps = false
      });
    }, () => console.warn('Trip GPS unavailable'), {enableHighAccuracy:true, maximumAge:3000, timeout:15000});
  }

  markStopServed(): void {
    const trip = this.selectedJob;
    this.bookingService.completeStop(trip.id).subscribe({
      next: () => trip.stopReached = true,
      error: () => alert('Unable to mark the stop completed. Try again.')
    });
  }

  selectJob(job: any): void {
    this.watchTrip(job);
    this.selectedJob = job;
    if (job.status === 'ARRIVED') {
      this.viewMode = 'ARRIVED';
    } else if (['STARTED', 'IN_PROGRESS'].includes(job.status)) {
      this.viewMode = 'IN_PROGRESS';
      this.startJobTimer();
    } else {
      this.viewMode = 'DETAILS';
    }
  }

  getStatusClass(status: string): string {
    if (['ASSIGNED', 'ACCEPTED'].includes(status)) return 'status-badge st-assigned';
    if (['STARTED', 'IN_PROGRESS', 'DRIVER_ON_THE_WAY', 'ARRIVED'].includes(status)) return 'status-badge st-progress';
    if (status === 'COMPLETED') return 'status-badge st-completed';
    return 'status-badge st-cancelled';
  }

  openNavigationMap(): void {
    this.showNavModal = true;
  }

  onStartDrivingToPickup(): void {
    if (!this.selectedJob) return;
    this.bookingService.markArriving(this.selectedJob.id).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.updateSelectedJob(res.data);
        } else {
          this.selectedJob.status = 'DRIVER_ON_THE_WAY';
        }
      },
      error: (err) => {
        alert(err?.error?.message || 'Could not update status to DRIVER_ON_THE_WAY');
      }
    });
  }

  onMarkArrived(): void {
    if (!this.selectedJob) return;
    this.bookingService.markArrived(this.selectedJob.id).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.updateSelectedJob(res.data);
        } else {
          this.selectedJob.status = 'ARRIVED';
        }
        this.viewMode = 'ARRIVED';
      },
      error: (err) => {
        alert(err?.error?.message || 'Could not update status to ARRIVED');
      }
    });
  }

  onArrivedFromMap(): void {
    this.showNavModal = false;
    this.onMarkArrived();
  }

  openOtpDialog(): void {
    this.showOtpDialog = true;
    this.otpValue = '';
    this.otpError = '';
  }

  closeOtpDialog(): void {
    this.showOtpDialog = false;
    this.otpValue = '';
    this.otpError = '';
  }

  onVerifyOtp(): void {
    const rawOtp = String(this.otpValue ?? '').trim();
    if (!rawOtp || rawOtp.length < 4) {
      this.otpError = 'Please enter the valid 4-digit OTP provided by customer.';
      return;
    }

    if (!this.selectedJob) return;

    this.isVerifyingOtp = true;
    this.otpError = '';

    this.bookingService.verifyOtp(this.selectedJob.id, rawOtp).subscribe({
      next: (res) => {
        this.isVerifyingOtp = false;
        if (res.success && res.data) {
          this.updateSelectedJob(res.data);
          this.showOtpDialog = false;
          this.viewMode = 'IN_PROGRESS';
          this.startJobTimer();
        } else {
          this.otpError = res.message || 'OTP Verification failed';
        }
      },
      error: (err) => {
        this.isVerifyingOtp = false;
        this.otpError = err?.error?.message || 'Invalid OTP. Please check with customer and try again.';
      }
    });
  }

  onDeclineJob(): void {
    if (this.selectedJob) {
      if (confirm('Are you sure you want to decline this job?')) {
        this.bookingService.withdraw(this.selectedJob.id).subscribe({
          next: () => {
            this.alerts.notify('OFFER_DECLINED', this.selectedJob.id);
            this.selectedJob = null;
            this.loadBookings();
          },
          error: (err) => alert(err?.error?.message || 'Could not decline job')
        });
      }
    }
  }

  getDisplayBookingId(job: any): string {
    if (!job) return 'RENTRON-01';
    const num = String(job.bookingNumber || '');
    if (num.startsWith('RENTRON-')) return num;
    const id = job.id || 1;
    return `RENTRON-${id < 10 ? '0' + id : id}`;
  }


  private updateSelectedJob(job: any): void {
    const previous = this.selectedJob;
    if (!previous || job?.id !== previous.id) return;
    this.selectedJob = {
      ...previous, ...job,
      customerName: job.customerName || previous.customerName,
      customerPhone: job.customerPhone || previous.customerPhone
    };
  }

  getCustomerName(): string {
    return this.selectedJob?.customerName || this.selectedJob?.bookedByName || 'Customer';
  }

  getCustomerPhone(): string {
    return this.selectedJob?.customerPhone || this.selectedJob?.bookedPhone || this.selectedJob?.phone || '';
  }

  onCallCustomer(): void {
    const phone = this.getCustomerPhone();
    if (!phone) return;
    window.location.href = `tel:${phone.replace(/\s+/g, '')}`;
  }

  onMessageCustomer(): void {
    const custName = this.getCustomerName();
    const custPhone = this.getCustomerPhone();
    const bId = this.selectedJob?.id;
    if (!bId) return;
    this.router.navigate(['/support'], {
      queryParams: {
        chat: 'customer',
        bookingId: bId,
        customerName: custName,
        customerPhone: custPhone
      }
    });
  }

  startJobTimer(): void {
    this.startedTimeText = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.isPaused = false;

    if (!this.timerInterval) {
      this.timerInterval = setInterval(() => {
        if (!this.isPaused) {
          this.elapsedSeconds++;
        }
      }, 1000);
    }
  }

  pauseJobTimer(): void {
    this.isPaused = true;
  }

  resumeJobTimer(): void {
    this.isPaused = false;
  }

  isMachineryJob(job: any): boolean {
    if (!job) return false;

    // Check bookingType
    const bookingType = String(job.bookingType || '').toUpperCase();
    if (
      bookingType.includes('EQUIPMENT') ||
      bookingType.includes('MACHINERY') ||
      bookingType.includes('HEAVY') ||
      bookingType.includes('JCB')
    ) {
      return true;
    }

    // Check fareBreakdownSnapshot
    if (job.fareBreakdownSnapshot) {
      try {
        const snap = typeof job.fareBreakdownSnapshot === 'string'
          ? JSON.parse(job.fareBreakdownSnapshot)
          : job.fareBreakdownSnapshot;
        const pType = String(snap.productType || snap.pricingModel || '').toUpperCase();
        if (
          pType.includes('EQUIPMENT') ||
          pType.includes('MACHINERY') ||
          pType.includes('JCB') ||
          pType.includes('EXCAVATOR') ||
          pType.includes('CRANE') ||
          pType.includes('ROLLER')
        ) {
          return true;
        }
      } catch (e) {}
    }

    // Check productType or category
    const productType = String(job.productType || job.category || '').toUpperCase();
    if (
      productType.includes('EQUIPMENT') ||
      productType.includes('MACHINERY') ||
      productType.includes('JCB') ||
      productType.includes('EXCAVATOR') ||
      productType.includes('CRANE') ||
      productType.includes('ROLLER')
    ) {
      return true;
    }

    // Check productName / service name keywords
    const name = String(job.productName || job.serviceName || '').toLowerCase();
    const machineryKeywords = [
      'jcb',
      'excavator',
      'crane',
      'roller',
      'dozer',
      'loader',
      'compactor',
      'tractor',
      'heavy equipment',
      'machinery',
      'backhoe'
    ];
    if (machineryKeywords.some(kw => name.includes(kw))) {
      return true;
    }

    return false;
  }

  onOpenEndJobModal(): void {
    if (!this.selectedJob) return;

    if (this.isMachineryJob(this.selectedJob)) {
      // Machinery: requires site completion photo & work notes
      this.showEndJobModal = true;
    } else {
      // Car / Bike / Cab / Auto: complete ride directly with confirmation
      if (confirm('Are you sure you want to complete this ride?')) {
        this.completeJobDirectly();
      }
    }
  }

  completeJobDirectly(): void {
    if (!this.selectedJob) return;

    if (this.selectedJob.paymentStatus === 'PAID') {
      this.finalizeJobDirectly();
    } else {
      // Prompt payment verification: Cash vs Online
      this.showPaymentModal = true;
    }
  }

  finalizeJobDirectly(): void {
    if (!this.selectedJob) return;
    this.bookingService.completeJob(this.selectedJob.id).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.updateSelectedJob(res.data);
        } else {
          this.selectedJob.status = 'COMPLETED';
        }
        this.clearTimer();
        this.viewMode = 'DETAILS';
        alert('Ride completed successfully! Earnings have been credited to your account.');
        this.loadBookings();
      },
      error: (err) => alert(err?.error?.message || 'Failed to complete ride.')
    });
  }

  onConfirmCashPayment(): void {
    if (!this.selectedJob) return;
    this.isProcessingCash = true;

    this.bookingService.confirmCashPayment(this.selectedJob.id).subscribe({
      next: (res) => {
        this.isProcessingCash = false;
        this.showPaymentModal = false;
        if (res.success && res.data) {
          this.updateSelectedJob(res.data);
        } else {
          this.selectedJob.status = 'COMPLETED';
          this.selectedJob.paymentStatus = 'PAID';
        }
        this.clearTimer();
        this.viewMode = 'DETAILS';

        if (this.pendingProofUpload) {
          this.pendingProofUpload();
          this.pendingProofUpload = null;
        }

        alert('Cash payment confirmed! Ride closed and earnings recorded.');
        this.loadBookings();
      },
      error: (err) => {
        this.isProcessingCash = false;
        alert(err?.error?.message || 'Could not record cash payment.');
      }
    });
  }

  loadRazorpayScript(callback: () => void): void {
    if ((window as any).Razorpay) {
      callback();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => callback();
    script.onerror = () => { this.isProcessingRazorpay = false; alert('Could not load checkout.'); };
    document.head.appendChild(script);
  }

  onCollectOnlineViaRazorpay(): void {
    if (!this.selectedJob) return;
    const bookingId = this.selectedJob.id;
    if (!bookingId || this.isProcessingRazorpay) return;
    this.isProcessingRazorpay = true;
    const failed = (message: string) => {
      this.isProcessingRazorpay = false;
      alert(message);
    };
    this.bookingService.createRazorpayOrder(bookingId).subscribe({
      next: res => {
        const order = res.data;
        if (!res.success || !order?.orderId || !order.keyId) return failed('Checkout is unavailable.');
        this.loadRazorpayScript(() => {
          const checkout = new (window as any).Razorpay({
            key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency,
            name: 'Rentron', description: 'Booking ' + order.bookingNumber,
            modal: { ondismiss: () => { this.isProcessingRazorpay = false; } },
            handler: (response: any) => {
              if (response.razorpay_order_id !== order.orderId || !response.razorpay_payment_id || !response.razorpay_signature)
                return failed('Incomplete payment response. Check payment status before retrying.');
              this.bookingService.verifyPaymentSignature({
                bookingId, razorpayOrderId: order.orderId, razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature
              }).subscribe({
                next: result => {
                  this.isProcessingRazorpay = false;
                  if (!result.success) return failed('Verification pending. Check payment status.');
                  if (this.selectedJob?.id !== bookingId) return;
                  this.showPaymentModal = false;
                  this.selectedJob.paymentStatus = 'PAID';
                  this.selectedJob.status = 'COMPLETED';
                  this.clearTimer();
                  this.viewMode = 'DETAILS';
                  const proof = this.pendingProofUpload;
                  this.pendingProofUpload = null;
                  if (proof) proof(); else this.loadBookings();
                },
                error: () => failed('Unable to verify payment. Check payment status before retrying.')
              });
            }
          });
          checkout.open();
        });
      },
      error: err => failed(err.error?.message || 'Checkout is unavailable.')
    });
  }

  onJobEndedWithProof(event: { proofPhoto: File | null; description: string }): void {
    this.showEndJobModal = false;
    if (!this.selectedJob) return;

    const finalize = () => {
      this.bookingService.completeJob(this.selectedJob.id).subscribe({
        next: (res) => {
          if (res.success && res.data) {
            this.updateSelectedJob(res.data);
          } else {
            this.selectedJob.status = 'COMPLETED';
          }
          this.clearTimer();
          this.viewMode = 'DETAILS';
          alert('Job marked as COMPLETED! Earnings have been credited to your account.');
          this.loadBookings();
        },
        error: (err) => alert(err?.error?.message || 'Failed to complete job')
      });
    };

    const runProof = () => {
      if (event.proofPhoto) {
        this.bookingService.uploadProof(this.selectedJob.id, event.proofPhoto).subscribe({
          next: () => finalize(),
          error: () => {
            this.showEndJobModal = true;
            alert('Proof upload failed. Please retry with a JPEG, PNG or WebP up to 15 MB.');
          }
        });
      } else {
        finalize();
      }
    };

    if (this.selectedJob.paymentStatus === 'PAID') {
      runProof();
    } else {
      this.pendingProofUpload = runProof;
      this.showPaymentModal = true;
    }
  }

  formatTimer(totalSeconds: number): string {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }

  onPaymentCompleted(event: { success: boolean; data?: any; error?: string }): void {
    if (event.success) {
      if (this.selectedJob) {
        this.selectedJob.paymentStatus = 'PAID';
      }
      alert('Payment successful! Transaction ID: ' + (event.data?.paymentId || 'N/A'));
    } else {
      alert('Payment failed: ' + (event.error || 'Unknown error'));
    }
  }

  private clearTimer(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  ngOnDestroy(): void {
    if (this.gpsWatch != null) navigator.geolocation.clearWatch(this.gpsWatch);
    this.clearTimer();
  }
}
