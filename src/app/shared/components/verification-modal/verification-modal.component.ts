import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

@Component({
  selector: 'app-verification-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './verification-modal.component.html',
  styleUrl: './verification-modal.component.scss'
})
export class VerificationModalComponent {
  private router = inject(Router);

  @Input() isOpen: boolean = false;
  @Input() supportPhone: string = '+91 98765 43210';
  @Input() supportEmail: string = 'support@rentron.in';

  @Output() close = new EventEmitter<void>();
  @Output() goToDocuments = new EventEmitter<void>();

  get cleanPhone(): string {
    return (this.supportPhone || '').replace(/[^\d+]/g, '');
  }

  onClose(): void {
    this.close.emit();
  }

  onGoToDocuments(): void {
    this.close.emit();
    this.goToDocuments.emit();
    this.router.navigate(['/profile'], { queryParams: { tab: 'vehicles', action: 'upload_rc' } });
  }

  callSupport(): void {
    if (this.cleanPhone) {
      window.location.href = `tel:${this.cleanPhone}`;
    }
  }

  emailSupport(): void {
    if (this.supportEmail) {
      window.location.href = `mailto:${this.supportEmail}?subject=Driver%20Partner%20Verification%20Assistance`;
    }
  }
}
