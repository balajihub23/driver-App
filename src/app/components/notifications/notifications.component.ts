import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { BottomNavigationComponent } from '../../shared/components/bottom-navigation/bottom-navigation.component';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.scss'
})
export class NotificationsComponent implements OnInit {
  notificationService = inject(NotificationService);
  router = inject(Router);

  notifications: any[] = [];

  ngOnInit(): void {
    this.loadInbox();
  }

  loadInbox(): void {
    this.notificationService.getInbox().subscribe({
      next: (res) => {
        if (res && res.success && res.data) {
          this.notifications = res.data;
        } else {
          this.notifications = [];
        }
      },
      error: () => {
        this.notifications = [];
      }
    });
  }

  getRelativeTime(timestamp: string | Date | undefined): string {
    if (!timestamp) return 'Just now';
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) return 'Just now';
    const diffMs = Date.now() - date.getTime();
    if (diffMs < 0) return 'Just now';

    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';

    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin === 1 ? '1 minute ago' : `${diffMin} minutes ago`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return diffHours === 1 ? '1 hour ago' : `${diffHours} hours ago`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return diffDays === 1 ? '1 day ago' : `${diffDays} days ago`;

    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  getNotificationIcon(type: string): string {
    const t = type ? type.toUpperCase() : '';
    switch (t) {
      case 'BOOKING': return '🚜';
      case 'PAYMENT': return '💰';
      case 'SUPPORT': return '🎧';
      case 'DOCUMENT': return '🪪';
      case 'VEHICLE': return '🚗';
      default: return '🔔';
    }
  }

  onMarkAllRead(): void {
    this.notificationService.markAllAsRead().subscribe({
      next: () => {
        this.notifications.forEach(n => n.isRead = true);
      },
      error: () => {
        this.notifications.forEach(n => n.isRead = true);
      }
    });
  }

  onNotificationTap(notification: any): void {
    if (!notification.isRead) {
      notification.isRead = true;
      this.notificationService.markAsRead(notification.id).subscribe();
    }

    const t = notification.notificationType ? notification.notificationType.toUpperCase() : '';
    if (t === 'BOOKING') {
      this.router.navigate(['/jobs']);
    } else if (t === 'PAYMENT') {
      this.router.navigate(['/earnings']);
    } else if (t === 'VEHICLE' || t === 'DOCUMENT') {
      this.router.navigate(['/profile']);
    } else if (t === 'SUPPORT') {
      const ticketId = notification.ticketId || notification.targetId;
      if (ticketId) {
        this.router.navigate(['/support'], { queryParams: { ticketId } });
      } else {
        this.router.navigate(['/support']);
      }
    }
  }
}
