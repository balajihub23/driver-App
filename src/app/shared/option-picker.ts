import { AfterViewInit, Component, Directive, ElementRef, EventEmitter, inject, Input, OnDestroy, Output, ViewChild } from '@angular/core';

@Component({
  selector: 'app-option-picker',
  standalone: true,
  template: `
    <dialog #panel aria-labelledby="picker-heading">
      <header><strong id="picker-heading">{{label}}</strong>
        <button type="button" aria-label="Close" (click)="panel.close()">×</button>
      </header>
      <div class="choices">
        @for (choice of choices; track choice) {
          <button type="button" [attr.aria-pressed]="choice === value"
                  (click)="valueChange.emit(choice); panel.close()">{{choice}}
            @if (choice === value) { <span aria-hidden="true">✓</span> }
          </button>
        }
      </div>
    </dialog>`,
  styles: [`
    :host { display:contents }
    dialog { margin:auto; padding:0; border:0; width:min(360px,90vw); max-height:80dvh; border-radius:18px;
      background:var(--surface,#fff); color:var(--text-primary,#172337); overflow:hidden; }
    dialog[open] {display:flex;flex-direction:column}
    dialog::backdrop { background:#10182780 }
    header,button { display:flex; align-items:center; justify-content:space-between; gap:10px }
    header { padding:6px 8px 6px 18px; border-bottom:1px solid var(--border,#ddd) }
    button { min-height:44px; border:0; background:transparent; color:inherit; font:inherit; cursor:pointer }
    header button { width:44px; justify-content:center; font-size:24px }
    .choices { overflow:auto; overscroll-behavior:contain; padding:8px }
    .choices button { width:100%; text-align:left; padding:12px; border-radius:10px; overflow-wrap:anywhere }
    button[aria-pressed=true] { background:#fff3c4; color:#493400; font-weight:600 }
    button:focus-visible { outline:2px solid #d88b00; outline-offset:-2px }
  `]
})
export class OptionPicker {
  @Input() label = '';
  @Input() choices: string[] = [];
  @Input() value = '';
  @Output() valueChange = new EventEmitter<string>();
  @ViewChild('panel') panel!: ElementRef<HTMLDialogElement>;
  open() {
    const dialog = this.panel.nativeElement;
    dialog.showModal();
    const selected = dialog.querySelector<HTMLElement>('[aria-pressed=true]');
    selected?.focus({preventScroll:true});
    selected?.scrollIntoView({block:'nearest'});
  }
}

// Keep the existing search fields and action menus anchored to their triggers.
@Directive({selector:'[fitMenu]', standalone:true})
export class FitMenu implements AfterViewInit, OnDestroy {
  private menu = inject(ElementRef<HTMLElement>).nativeElement;
  private frame = 0;
  private events = new AbortController();
  ngAfterViewInit() {
    if (typeof window === 'undefined') return;
    const opts = {signal:this.events.signal, passive:true};
    window.addEventListener('resize',this.schedule,opts);
    window.visualViewport?.addEventListener('resize',this.schedule,opts);
    window.visualViewport?.addEventListener('scroll',this.schedule,opts);
    window.addEventListener('scroll',this.schedule,{...opts,capture:true});
    this.schedule();
  }
  private schedule = () => {
    if(this.frame) return;
    this.frame = requestAnimationFrame(()=>{
      this.frame = 0;
      const trigger = this.menu.previousElementSibling;
      if(!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const above = rect.top - top - 12;
      const below = bottom - rect.bottom - 12;
      const flip = below < 230 && above > below;
      const style = this.menu.style;
      style.top = flip ? 'auto' : '';
      style.bottom = flip ? 'calc(100% + 4px)' : '';
      style.maxHeight = Math.max(0,Math.min(260,flip ? above : below)) + 'px';
      style.maxWidth = Math.max(0,(viewport?.width ?? window.innerWidth)-16) + 'px';
      style.overflowY = 'auto';
      style.overscrollBehavior = 'contain';
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const right = left + (viewport?.width ?? window.innerWidth) - 16;
      style.translate = 'none';
      const bounds = this.menu.getBoundingClientRect();
      style.translate = (Math.max(left-bounds.left,Math.min(0,right-bounds.right)))+'px 0';
    });
  };
  ngOnDestroy() {
    this.events.abort();
    if(this.frame) cancelAnimationFrame(this.frame);
  }
}
