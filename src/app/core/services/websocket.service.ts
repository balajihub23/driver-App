import { BookingAlertsService } from './booking-alerts.service';
import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Subject, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { HttpClient } from '@angular/common/http';

export interface JobOfferEvent {
  bookingId: number;
  bookingNumber?: string;
  productName?: string;
  pickupLocation?: string;
  dropLocation?: string;
  distance?: string;
  estimatedEarning?: number;
  duration?: string;
  expiresInSeconds?: number;
  rawPayload?: any;
}

export interface SupportSocketEvent {
  type: 'SUPPORT_CHAT_MESSAGE' | 'SUPPORT_TICKET_STATUS';
  ticketId: number;
  ticketNumber?: string;
  subject?: string;
  category?: string;
  message?: any;
  status?: string;
  rawPayload?: any;
}

export interface LifecycleSocketEvent {
  bookingId: number;
  status: string;
  event: string;
  rawPayload?: any;
}

@Injectable({
  providedIn: 'root'
})
export class WebSocketService {
  private alerts = inject(BookingAlertsService);
  private platformId = inject(PLATFORM_ID);
  private authService = inject(AuthService);
  private http = inject(HttpClient);

  private readonly baseUrl = environment.serverApi;
  private ws: WebSocket | null = null;
  private jobOfferSubject = new Subject<JobOfferEvent>();
  private supportMessageSubject = new Subject<SupportSocketEvent>();
  private lifecycleSubject = new Subject<LifecycleSocketEvent>();

  jobOffer$: Observable<JobOfferEvent> = this.jobOfferSubject.asObservable();
  supportMessage$: Observable<SupportSocketEvent> = this.supportMessageSubject.asObservable();
  lifecycleEvent$: Observable<LifecycleSocketEvent> = this.lifecycleSubject.asObservable();
  private authOtpSubject = new Subject<any>();
  authOtp$: Observable<any> = this.authOtpSubject.asObservable();

  private currentUserId?: number | string;
  private currentDriverId?: number | string;
  private subscribedDestinations = new Set<string>();
  private sessionToken = "";
  private stompConnected = false;
  private heartbeatTimer: any = null;
  private reconnectTimer: any = null;
  private reconnectDelayMs = 3000;
  private wakeListenersRegistered = false;

  connectWebSocket(userId?: number | string, driverId?: number | string): void {
    if (!isPlatformBrowser(this.platformId)) return;

    // A connection opened for OTP has an anonymous STOMP principal.
    if (this.ws?.readyState === WebSocket.OPEN && this.sessionToken !== (this.authService.getAccessToken() || '')) {
      this.ws.onclose = null;
      this.disconnectWebSocket();
    }
    if (userId) this.currentUserId = userId;
    if (driverId) this.currentDriverId = driverId;

    this.registerWakeListeners();

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.stompConnected) {
        this.resubscribeTopics();
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    const wsProtocol = this.baseUrl.startsWith('https') ? 'wss' : 'ws';
    const cleanBase = this.baseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

    // Spring STOMP raw WebSocket endpoint: /ws-rentron/websocket
    const primaryWsUrl = `${wsProtocol}://${cleanBase}/ws-rentron/websocket`;
    const fallbackWsUrl = `${wsProtocol}://${cleanBase}/ws-rentron`;

    const tryConnect = (targetUrl: string, isFallback: boolean = false) => {
      try {
        this.ws = new WebSocket(targetUrl);

        this.ws.onopen = () => {
          console.log('[WebSocket] Transport connected to:', targetUrl);
          this.subscribedDestinations.clear();
          this.stompConnected = false;
          const token = this.authService.getAccessToken();
          this.sessionToken = token || "";
          const authHeaders = token
            ? `Authorization:Bearer ${token}\ntoken:${token}\n`
            : '';

          // Send STOMP CONNECT; subscriptions wait until CONNECTED arrives,
          // otherwise auth is not yet settled and guarded topics would be
          // rejected (the server closes the whole session on that).
          const connectFrame = `CONNECT\naccept-version:1.1,1.0\nheart-beat:10000,10000\n${authHeaders}\n\u0000`;
          this.ws?.send(connectFrame);
        };

        this.ws.onmessage = (event) => {
          const raw: string = typeof event.data === 'string' ? event.data : '';
          if (!raw) return;

          // A single WS message can carry several STOMP frames (null-terminated)
          const frames = raw.split('\u0000').filter(f => f.trim().length > 0);
          for (const frame of frames) {
            this.handleStompFrame(frame);
          }
        };

        this.ws.onerror = () => {
          if (!isFallback) {
            tryConnect(fallbackWsUrl, true);
          } else {
            console.warn('[WebSocket] Unavailable at', targetUrl, '. Polling/REST fallback mode active.');
          }
        };

        this.ws.onclose = () => {
          this.ws = null;
          this.stompConnected = false;
          this.subscribedDestinations.clear();
          this.stopHeartbeat();
          this.scheduleReconnect();
        };
      } catch (e) {
        if (!isFallback) {
          tryConnect(fallbackWsUrl, true);
        }
      }
    };

    tryConnect(primaryWsUrl);
  }

  private handleStompFrame(frame: string): void {
    try {
      const command = frame.split('\n', 1)[0].trim();

      if (command === 'CONNECTED') {
        console.log('[WebSocket] STOMP session established');
        this.stompConnected = true;
        this.reconnectDelayMs = 3000; // reset backoff on success
        this.startHeartbeat();
        this.resubscribeTopics();
        return;
      }

      if (command === 'ERROR') {
        // Make broker rejections (auth failures etc.) visible instead of silent
        console.error('[WebSocket] STOMP ERROR frame from server:', frame);
        return;
      }

      if (!frame.includes('{')) return;

      const jsonStart = frame.indexOf('{');
      const jsonEnd = frame.lastIndexOf('}');
      if (jsonStart === -1 || jsonEnd === -1) return;

      const data = JSON.parse(frame.substring(jsonStart, jsonEnd + 1));
      const payload = data.payload || data;
      if (['TIP_APPROVED','TIP_DECLINED','BOOKING_ASSIGNED'].includes(data.eventType || data.type)) {
        this.alerts.notify(data.eventType || data.type, payload.bookingId, payload.amount);
        if (data.eventType !== 'BOOKING_ASSIGNED') return;
      }

      if (data && (data.type === 'AUTH_OTP' || data.eventType === 'AUTH_OTP')) {
        this.authOtpSubject.next(data);
      } else if (data && (data.type === 'NEW_BOOKING' || data.type === 'NEW_BOOKING_OFFER' || data.eventType === 'DRIVER_OFFER' || data.type === 'SCHEDULED_RIDE_ALERT' || data.eventType === 'SCHEDULED_RIDE_ALERT' || payload.type === 'SCHEDULED_RIDE_ALERT' || payload.type === 'NEW_BOOKING' || payload.type === 'NEW_BOOKING_OFFER' || (payload.bookingId && !payload.status && frame.includes('destination:/topic/booking-offers/')))) {
        console.log('[WebSocket] Job offer received:', payload);
        this.emitOffer(payload);
      } else if (data && (data.type === 'SUPPORT_CHAT_MESSAGE' || data.type === 'SUPPORT_TICKET_STATUS')) {
        this.emitSupportEvent(data);
      } else if (data && (data.status || data.event || data.type === 'BOOKING_ALREADY_ASSIGNED' || payload.status || payload.event)) {
        this.emitLifecycleEvent(payload);
      }
    } catch (e) {
      console.error('[WebSocket] Error parsing frame:', e);
    }
  }

  // STOMP heartbeat (bare EOL). Also keeps reverse proxies (nginx ~60s idle
  // timeout) from silently killing the connection.
  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try { this.ws.send('\n'); } catch (_) {}
      }
    }, 10000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 1.5, 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.ws) {
        this.connectWebSocket(this.currentUserId, this.currentDriverId);
      }
    }, delay);
  }

  // Reconnect immediately when the device comes back online or the app
  // returns to the foreground, instead of waiting out the backoff timer.
  private registerWakeListeners(): void {
    if (this.wakeListenersRegistered || typeof window === 'undefined') return;
    this.wakeListenersRegistered = true;

    const reviveNow = () => {
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.reconnectDelayMs = 3000;
        this.connectWebSocket(this.currentUserId, this.currentDriverId);
      }
    };

    window.addEventListener('online', reviveNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reviveNow();
    });
    document.addEventListener('resume', reviveNow); // Cordova foreground event
  }

  private subscribeToDestination(destination: string, id: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.stompConnected) return;
    if (this.subscribedDestinations.has(destination)) return;
    this.subscribedDestinations.add(destination);
    const subFrame = `SUBSCRIBE\nid:${id}\ndestination:${destination}\n\n\u0000`;
    this.ws.send(subFrame);
    console.log('[WebSocket] Subscribed to:', destination);
  }

  private resubscribeTopics(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.stompConnected) return;

    this.subscribeToDestination('/topic/auth-otp', 'sub-auth-otp');
    this.subscribeToDestination('/topic/booking-offers', 'sub-offers-broadcast');
    this.subscribeToDestination('/topic/bookings/events', 'sub-bookings-events');

    // Per-user topics are auth-guarded server-side: subscribing without a valid
    // JWT makes the broker reject and CLOSE the whole session. Skip when logged out.
    if (!this.authService.getAccessToken()) return;

    if (!this.sessionToken) return;
    if (this.currentUserId) {
      this.subscribeToDestination(`/topic/booking-offers/${this.currentUserId}`, `sub-offers-u-${this.currentUserId}`);
      this.subscribeToDestination(`/topic/support-messages/${this.currentUserId}`, `sub-support-u-${this.currentUserId}`);
      this.subscribeToDestination(`/topic/user-events/${this.currentUserId}`, `sub-events-u-${this.currentUserId}`);
      this.subscribeToDestination('/queue/booking-offers', 'sub-queue-offers');
      this.subscribeToDestination('/user/queue/booking-offers', 'sub-user-queue-offers');
    }

    if (this.currentDriverId && String(this.currentDriverId) !== String(this.currentUserId)) {
      this.subscribeToDestination(`/topic/booking-offers/${this.currentDriverId}`, `sub-offers-d-${this.currentDriverId}`);
    }
  }

  subscribeToBooking(bookingId: number): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.stompConnected) {
      this.subscribeToDestination(`/topic/booking/${bookingId}`, `sub-booking-${bookingId}`);
    }
  }

  emitOffer(data: any): void {
    if (data.status === 'SCHEDULED') return;
    const offer: JobOfferEvent = {
      bookingId: data.bookingId,
      bookingNumber: data.bookingNumber || `BK-${data.bookingId}`,
      productName: data.productName || (data.vehicleType ? `${data.vehicleType} Vehicle` : 'Rentron Ride'),
      pickupLocation: data.pickupAddress || data.pickupLocation || 'Nearby Pickup Location',
      dropLocation: data.destinationAddress || data.dropLocation || data.rentalPackage || '',
      distance: data.distanceKm ? `${data.distanceKm} km` : (data.distance || 'Near you'),
      estimatedEarning: data.driverAmount || data.totalAmount || data.estimatedEarning || 0,
      duration: data.durationHours && data.bookingType === 'HEAVY_EQUIPMENT' ? data.durationHours + ' h' : data.estimatedDurationMinutes ? `${data.estimatedDurationMinutes} mins` : (data.rentalPackage || data.outstationTripType?.replace('_', ' ') || data.duration || 'Standard'),
      expiresInSeconds: data.expiresInSeconds || 30,
      rawPayload: data
    };

    this.jobOfferSubject.next(offer);
  }

  emitLifecycleEvent(data: any): void {
    const evt: LifecycleSocketEvent = {
      bookingId: data.bookingId,
      status: data.status,
      event: data.event || data.type || '',
      rawPayload: data
    };
    this.lifecycleSubject.next(evt);
  }

  emitSupportEvent(data: any): void {
    const evt: SupportSocketEvent = {
      type: data.type || 'SUPPORT_CHAT_MESSAGE',
      ticketId: data.ticketId,
      ticketNumber: data.ticketNumber || ('INC-' + data.ticketId),
      subject: data.subject || 'Support Ticket Update',
      category: data.category || 'Support',
      message: data.message,
      status: data.status,
      rawPayload: data
    };

    this.supportMessageSubject.next(evt);
  }

  disconnectWebSocket(): void {
    this.stopHeartbeat();
    this.currentUserId = this.currentDriverId = undefined;
    this.stompConnected = false;
    this.sessionToken = "";
    if (this.ws) {
      this.ws.close();
      this.ws = null;
      this.subscribedDestinations.clear();
    }
  }
}
