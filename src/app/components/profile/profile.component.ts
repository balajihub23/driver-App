import { OptionPicker, FitMenu } from '../../shared/option-picker';
import { FleetOperatorComponent } from './fleet-operator';
import { validEmail } from '../../core/email-validation';
import { forkJoin } from 'rxjs';
import { Component, ChangeDetectorRef, OnInit, inject, PLATFORM_ID, HostListener } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { BottomNavigationComponent } from '../../shared/components/bottom-navigation/bottom-navigation.component';
import { ImageUploadModalComponent } from '../../shared/components/image-upload-modal/image-upload-modal.component';
import { DriverService } from '../../core/services/driver.service';
import { BookingService } from '../../core/services/booking.service';
import { AuthService } from '../../core/services/auth.service';
import { ThemeService, ThemeMode } from '../../core/services/theme.service';
import { DocumentService } from '../../core/services/document.service';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { LogoutModalComponent } from '../../shared/components/logout-modal/logout-modal.component';

import { VehicleMasterService, VehicleType, VehicleSubModel } from '../../core/services/vehicle-master.service';
import { LanguageManagerService, GlobalAutoTranslateService, SupportedLanguage, LanguageSwitcherComponent } from '../../plugins/language-plugin';

export type ProfileSubView =
  | 'MAIN'
  | 'PERSONAL_INFO'
  | 'PROFILE_PHOTO'
  | 'BANK_DETAILS'
  | 'ADD_BANK_DETAILS'
  | 'EDIT_PERSONAL_INFO'
  | 'MY_DOCUMENTS'
  | 'DOCUMENT_DETAIL'
  | 'UPLOAD_DOCUMENT'
  | 'LANGUAGE'
  | 'MY_VEHICLES'
  | 'VEHICLE_DETAILS'
  | 'FLEET'
  | 'FLEET_VEHICLE_DETAIL'
  | 'ADD_VEHICLE_TYPE'
  | 'ADD_VEHICLE_MODEL'
  | 'ADD_VEHICLE_EXP'
  | 'ADD_VEHICLE_FORM'
  | 'UPLOAD_VEHICLE_RC'
  | 'UPLOAD_VEHICLE_INSURANCE'
  | 'UPLOAD_VEHICLE_AGREEMENT'
  | 'UPLOAD_VEHICLE_PHOTOS'
  | 'VEHICLE_SUBMITTED'
  | 'TERMS'
  | 'PRIVACY';

export interface DocumentItem {
  id?: number;
  docTypeKey: string; // AADHAAR, LICENSE, PAN, RC, PHOTO, INSURANCE
  title: string;
  status: 'VERIFIED' | 'UNDER_REVIEW' | 'REJECTED' | 'NOT_UPLOADED';
  docNumber?: string;
  expiryDate?: string;
  issuingAuthority?: string;
  submittedOn?: string;
  fileName?: string;
  fileUrl?: string;
  rejectionReason?: string;
  previewUrl?: string;
}

export type VehicleStatus = 'Active' | 'Approved' | 'APPROVED' | 'Under Review' | 'PENDING_VERIFICATION' | 'Pending' | 'Rejected' | 'REJECTED' | string;
export type VehicleCategory = 'Car' | 'Auto' | 'Bike' | 'Machinery' | string;
export type FetchMode = 'MANUAL' | 'AUTO_VAHAN';

export interface VehicleDocumentRef {
  file?: File | null;
  name?: string;
  url?: string;
  status?: 'NOT_UPLOADED' | 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED';
  rejectionReason?: string;
  policyNumber?: string;
  provider?: string;
  agreementType?: string;
  regNumber?: string;
}

export interface DriverVehicle {
  id: number | string;
  vehicleTypeId?: number;
  vehicleModelId?: number;
  vehicleSubModelId?: number;
  regNumber: string;
  vehicleName: string;
  category: VehicleCategory;
  machineryModel?: string;
  machinerySubCategory?: string;
  experience?: string;
  status: VehicleStatus;
  isActive: boolean;
  rejectionReason?: string;
  fetchMode?: FetchMode;
  mfgYear?: string;
  machineClass?: string;
  chassisVin?: string;
  engineSerial?: string;
  powertrain?: 'DIESEL' | 'PETROL' | 'ELECTRIC' | 'HYBRID';
  vehicleDescription?: string;
  isVahanSynced?: boolean;
  applicationId?: string;
  submittedOn?: string;
  documents?: {
    rcFront?: VehicleDocumentRef;
    rcBack?: VehicleDocumentRef;
    insurance?: VehicleDocumentRef;
    agreement?: VehicleDocumentRef;
    photos?: {
      front?: string;
      side?: string;
      rear?: string;
      cabin?: string;
      engineSerialPlate?: string;
    };
  };
}

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [OptionPicker, FitMenu, FleetOperatorComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    BottomNavigationComponent,
    ImageUploadModalComponent,
    LogoutModalComponent,
    LanguageSwitcherComponent
  ],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.scss'
})
export class ProfileComponent implements OnInit {
  failedPhotoUrl = '';

  get avatarPhoto(): string {
    const url = this.editForm.profilePhotoUrl?.trim();
    return url && url !== this.failedPhotoUrl && !/^(?:https?:)?\/\/ui-avatars\.com\//i.test(url) ? url : '';
  }

  get profileName(): string {
    return this.driverProfile?.fullName?.trim() || this.editForm.fullName?.trim() || 'Driver';
  }

  get profileInitials(): string {
    const words = this.profileName.match(/[\p{L}\p{M}]+/gu) || [];
    if (!words[0]) return '?';
    const [first, second = ''] = Array.from(words[0]);
    return first.toUpperCase() + (words.length > 1
      ? Array.from(words[words.length - 1])[0].toUpperCase()
      : second.toLowerCase());
  }

  driverService = inject(DriverService);
  bookingService = inject(BookingService);
  authService = inject(AuthService);
  themeService = inject(ThemeService);
  documentService = inject(DocumentService);
  sanitizer = inject(DomSanitizer);
  router = inject(Router);
  route = inject(ActivatedRoute);
  http = inject(HttpClient);
  platformId = inject(PLATFORM_ID);

  totalJobsCount: number = 0;

  get isFleetDriver(): boolean {
    const role = isPlatformBrowser(this.platformId) ? localStorage.getItem('selectedRole') : null;
    const opType = this.driverProfile?.operationType || (isPlatformBrowser(this.platformId) ? localStorage.getItem('operationType') : null);
    return (this.driverProfile?.selectedRole || role) !== 'FLEET_OWNER' && opType === 'FLEET';
  }

  getSafeUrl(url: string): SafeResourceUrl {
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }

  currentView: ProfileSubView = 'MAIN';
  vehicleValidationError: string = '';
  isSubmittingVehicle: boolean = false;

  driverProfile: any = null;
  showPhotoModal: boolean = false;
  showFileViewerModal: boolean = false;
  viewingFileUrl: string = '';
  showActivateVehicleModal: boolean = false;
  activatingVehicle: DriverVehicle | null = null;
  isActivatingVehicle: boolean = false;
  isEditingSelectedVehicle: boolean = false;

  // Preferences toggles
  notificationsEnabled: boolean = true;

  // Edit form state
  editForm = {
    fullName: '',
    phone: '',
    email: '',
    dob: '',
    gender: '',
    address: '',
    city: '',
    profilePhotoUrl: ''
  };

  // Language state
  selectedLanguage: string = 'English';
  isLanguageModalOpen: boolean = false;

  openLanguageModal(): void {
    this.isLanguageModalOpen = true;
  }

  onLanguageChanged(langCode: any): void {
    const match = this.languages.find(l => l.code === langCode);
    if (match) {
      this.selectedLanguage = match.name;
      if (this.driverProfile) {
        this.driverProfile.preferredLanguage = match.name;
      }
      this.driverService.updateProfile({ preferredLanguage: match.name }).subscribe();
    }
  }
  languages = [
    { code: 'en', name: 'English', native: 'English' },
    { code: 'hi', name: 'Hindi', native: 'हिंदी' },
    { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
    { code: 'te', name: 'Telugu', native: 'తెలుగు' },
    { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
    { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
    { code: 'mr', name: 'Marathi', native: 'मराठी' },
    { code: 'bn', name: 'Bengali', native: 'বাংলা' },
    { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' }
  ];

  // Documents state (Clean, no hardcoded dummy data)
  documentsList: DocumentItem[] = [
    {
      docTypeKey: 'AADHAAR',
      title: 'Aadhaar Card',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    },
    {
      docTypeKey: 'LICENSE',
      title: 'Driving License',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    },
    {
      docTypeKey: 'PAN',
      title: 'PAN Card',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    },
    {
      docTypeKey: 'RC',
      title: 'Vehicle RC',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    },
    {
      docTypeKey: 'PHOTO',
      title: 'Photo',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    },
    {
      docTypeKey: 'INSURANCE',
      title: 'Insurance',
      status: 'NOT_UPLOADED',
      docNumber: '',
      expiryDate: '',
      issuingAuthority: '',
      submittedOn: '',
      fileName: '',
      fileUrl: ''
    }
  ];

  selectedDocItem: DocumentItem | null = null;

  // Upload Form state
  uploadDocNumber: string = '';
  uploadedFrontFile: File | null = null;
  uploadedBackFile: File | null = null;
  frontPreviewUrl: string = '';
  backPreviewUrl: string = '';

  // ==================== VEHICLE MANAGEMENT STATE ====================
  vehicleFilter: 'ALL' | 'Approved' | 'Pending' | 'Rejected' = 'ALL';
  selectedVehicle: DriverVehicle | null = null;
  activeVehicleUploadSlot: string = ''; // 'RC_FRONT', 'RC_BACK', 'INSURANCE', 'AGREEMENT', 'PHOTO_FRONT', 'PHOTO_SIDE', 'PHOTO_REAR', 'PHOTO_CABIN', 'PHOTO_ENGINE'

  // Dynamic vehicles list (No hardcoded dummy vehicles)
  vehiclesList: DriverVehicle[] = [];
  activeDocViewer: { title: string; url: string; isImage: boolean } | null = null;

  vehicleMasterService = inject(VehicleMasterService);
  languageManager = inject(LanguageManagerService);
  globalAutoTranslate = inject(GlobalAutoTranslateService);

  // Dynamic Vehicle Master Catalog
  dynamicVehicleTypes: VehicleType[] = [];
  dynamicSubModels: VehicleSubModel[] = [];
  dynamicCatalog: VehicleType[] = [];

  // Add Vehicle Wizard State
  defaultVehicleImage: string = 'assets/images/no-vehicle-image.svg';
  machineryModels: any[] = [
    { id: 'jcb_3dx', name: 'JCB 3DX', sub: 'Backhoe', specs: 'Backhoe Loader • 74 HP • 1.0 m³', icon: '🚜', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'tata_ex200', name: 'Tata Hitachi EX 200', sub: 'Excavator', specs: 'Hydraulic Excavator • 133 HP • 2.0 Ton', icon: '🏗️', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'cat_424b2', name: 'CAT 424B2', sub: 'Backhoe', specs: 'Backhoe Loader • 75 HP • General Purpose', icon: '🚜', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'mahindra_em', name: 'Mahindra EarthMaster', sub: 'Backhoe', specs: 'Backhoe Loader • 79 HP • Heavy Duty', icon: '🚜', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'komatsu_pc210', name: 'Komatsu PC210', sub: 'Excavator', specs: 'Hydraulic Excavator • 165 HP', icon: '🏗️', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'escorts_trx', name: 'Escorts TRX 2319', sub: 'Cranes', specs: 'Mobile Crane • 14 Ton Heavy Duty', icon: '🏗️', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 },
    { id: 'cat_d6n', name: 'CAT D6N XL', sub: 'Bulldozer', specs: 'Bulldozer • 166 HP Track Type', icon: '🚜', iconUrl: '', subModelId: 0, modelId: 0, typeId: 0 }
  ];

  experienceOptions = [
    '<1 year',
    '1-3 years',
    '3-5 years',
    '5-10 years',
    '10+ years'
  ];

  // New vehicle form model
  newVehicle: DriverVehicle = {
    id: 0,
    vehicleTypeId: undefined,
    vehicleModelId: undefined,
    vehicleSubModelId: undefined,
    regNumber: '',
    vehicleName: 'JCB 3DX EcoXcellence',
    category: 'Machinery',
    machineryModel: 'JCB 3DX',
    machinerySubCategory: 'Backhoe',
    experience: '3-5 years',
    status: 'Under Review',
    isActive: false,
    fetchMode: 'AUTO_VAHAN',
    mfgYear: '',
    machineClass: '',
    chassisVin: '',
    engineSerial: '',
    powertrain: 'DIESEL',
    vehicleDescription: '',
    isVahanSynced: false,
    applicationId: '',
    documents: {
      rcFront: {},
      rcBack: {},
      insurance: {},
      agreement: {},
      photos: {}
    }
  };

  // Document Upload Form Helper States
  rcForm = {
    regNumber: '',
    frontName: '',
    frontPreview: '',
    backName: '',
    backPreview: ''
  };

  insuranceForm = {
    policyNumber: '',
    providerName: '',
    fileName: '',
    previewUrl: ''
  };

  agreementForm = {
    type: 'Lease Agreement',
    regNumber: '',
    fileName: '',
    previewUrl: ''
  };

  photosForm = {
    front: '',
    side: '',
    rear: '',
    cabin: '',
    engineSerial: ''
  };

  isFetchingVahan: boolean = false;
  vahanFetchMessage: string = '';

  private fleetView = inject(ChangeDetectorRef);
  fleetRows: {id:number; name:string; registration:string; status:string; owner:boolean; operator:string; state:string; phone:string; email:string; year:string; vehicleClass:string; online:boolean; trips:number; earnings:number; liveJob?:number}[] = [];
  fleetBusy = false;
  fleetMessage = '';
  inviteId?: number;
  inviteOperatorPhone = '';

  ngOnInit(): void {
    this.loadProfile();
    this.loadVehicleMasterCatalog();

    const activeLang = this.languageManager.getCurrentLanguage();
    const foundLang = this.languages.find(l => l.code === activeLang);
    if (foundLang) {
      this.selectedLanguage = foundLang.name;
    }
    this.route.queryParams.subscribe(params => {
      this.requestFleet = false;
      this.pendingDetails = false;
      this.fromDashboard = params['action'] === 'upload_rc';
      this.fleetSection = params['section'] === 'operators' ? 'operators' : 'vehicles';
      this.startLive=params['live']==='true';
      this.operatorVehicle=this.fleetSection==='operators' ? Number(params['vehicle']) || undefined : undefined;
      this.focusVehicle = Number(params['vehicle']) || undefined;
      if (params['tab'] === 'fleet' || params['view'] === 'FLEET') {
        this.requestFleet = true;
        this.routeFleet();
      } else if (params['tab'] === 'vehicles' || params['view'] === 'MY_VEHICLES') {
        this.currentView = 'MY_VEHICLES';
        this.pendingDetails = this.fromDashboard;
        if (params['action'] === 'add') this.startAddVehicleFlow();
        this.openRequestedVehicle();
      } else if (!params['view'] && !params['tab']) {
        this.currentView = 'MAIN';
      }
    });
  }

  fromDashboard = false;
  private pendingDetails = false;
  private vehiclesLoaded = false;
  private catalogLoaded = false;
  private requestFleet = false;
  openOperator(id:number,state:string){
    if(state==='Assigned') {
      this.startLive=false;
      this.operatorVehicle=id;
    } else {
      this.fleetSection='vehicles';
      this.focusVehicle=id;
    }
  }
  operatorVehicle?:number;
  startLive=false;
  fleetSection = 'vehicles';
  focusVehicle?: number;
  get fleetOwner() { return this.driverProfile?.selectedRole === 'FLEET_OWNER'; }
  private routeFleet() {
    if (!this.requestFleet || !this.driverProfile?.id) return;
    this.requestFleet = false;
    if (this.fleetOwner || this.driverProfile.operationType === 'FLEET') this.openFleet();
    else this.router.navigate(['/profile'], {replaceUrl:true});
  }
  private openRequestedVehicle() {
    if (!this.pendingDetails || !this.vehiclesLoaded || !this.catalogLoaded || !this.driverProfile) return;
    this.pendingDetails = false;
    this.applyOnboardingVehicleType();
    const profile = this.driverProfile;
    const model = this.machineryModels.find(m => m.modelId === profile.vehicleModelId &&
      (m.subModelId ?? null) === (profile.vehicleSubModelId ?? null));
    if (model) this.selectMachineryOption(model);
    const existing = this.vehiclesList.find(v => !this.vehicleLocked(v));
    if (existing) {
      this.selectedVehicle = existing;
      this.isEditingSelectedVehicle = true;
      this.currentView = 'VEHICLE_DETAILS';
    } else if (this.vehiclesList.length) {
      this.currentView = 'MY_VEHICLES';
    } else {
      if (!model && profile.vehicleModelId) Object.assign(this.newVehicle, {
        vehicleTypeId: profile.vehicleTypeId, vehicleModelId: profile.vehicleModelId,
        vehicleSubModelId: profile.vehicleSubModelId, vehicleName: profile.selectedMachineryModel,
        machineryModel: profile.selectedMachineryModel
      });
      this.currentView = 'ADD_VEHICLE_FORM';
    }
    this.fleetView.markForCheck();
  }
  vehicleBack() {
    if (this.fromDashboard) this.router.navigate(['/dashboard'], {replaceUrl:true});
    else this.navigateTo(this.currentView === 'VEHICLE_DETAILS' ? 'MY_VEHICLES' : 'ADD_VEHICLE_TYPE');
  }
  private readonly fleetUrl = environment.serverApi + '/api/v1/vehicles';

  openFleet(): void {
    if (!this.fleetOwner && this.driverProfile?.operationType !== 'FLEET') return;
    this.currentView = 'FLEET';
    if (this.fleetBusy) return;
    this.fleetMessage = '';
    this.fleetBusy = true;
    this.http.get<typeof this.fleetRows>(this.fleetUrl + '/fleet').subscribe({
      next: rows => {
        this.fleetRows = rows;
        this.fleetBusy = false;
        this.fleetView.markForCheck();
      },
      error: err => this.fleetFailure(err)
    });
  }

  private fleetFailure(err: any): void {
    this.fleetBusy = false;
    this.fleetMessage = err.error?.message || 'Could not update fleet. Please refresh.';
    this.fleetView.markForCheck();
  }

  fleetAction(id: number, action: string): void {
    if (this.fleetBusy) return;
    if (action === 'release' && !confirm('End this assignment or cancel the pending invitation?')) return;
    const phone = this.inviteOperatorPhone.trim().replace(/^\+91(?=\d{10}$)/, '');
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(phone);
    if (action === 'invite' && !email && !/^[6-9][0-9]{9}$/.test(phone)) {
      this.fleetMessage = 'Enter a registered mobile number or email.';
      return;
    }
    this.fleetBusy = true;
    this.http.post(this.fleetUrl + '/' + id + '/' + action + '-operator', email ? {email:phone} : {phone}).subscribe({
      next: () => {
        this.driverService.clearAccess();
        this.inviteId = undefined;
        this.inviteOperatorPhone = '';
        this.fleetBusy = false;
        this.openFleet();
        if (action === 'invite') this.fleetMessage = 'Invitation sent. Waiting for the operator to accept.';
      },
      error: err => this.fleetFailure(err)
    });
  }

  applyOnboardingVehicleType(): void {
    const savedType = this.driverProfile?.selectedVehicleType ||
      (isPlatformBrowser(this.platformId) ? localStorage.getItem('selectedVehicleType') : null);

    if (savedType) {
      this.newVehicle.category = savedType;
      if (this.dynamicVehicleTypes && this.dynamicVehicleTypes.length > 0) {
        const matched = this.dynamicVehicleTypes.find(t =>
          t.name.toLowerCase() === savedType.toLowerCase() ||
          (t.code && t.code.toLowerCase() === savedType.toLowerCase())
        );
        if (matched) {
          this.selectVehicleTypeCard(matched);
        }
      }
    }
  }

  loadVehicleMasterCatalog(): void {
    this.vehicleMasterService.getCatalog().subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
          this.dynamicCatalog = res.data;
          this.dynamicVehicleTypes = res.data;
          this.applyOnboardingVehicleType();
        }
        this.catalogLoaded = true;
        this.openRequestedVehicle();
      },
      error: () => { this.catalogLoaded = true; this.openRequestedVehicle(); }
    });
  }

  buildDynamicMachineryModelsList(vType: VehicleType): void {
    if (!vType.models || vType.models.length === 0) {
      this.machineryModels = [];
      return;
    }

    const defaultEmoji = this.getDefaultEmojiForType(vType);
    const dynamicList: any[] = [];
    vType.models.forEach(m => {
      const modelIconUrl = this.isImageUrl(m.iconUrl) ? m.iconUrl : (this.isImageUrl((m as any).icon_url) ? (m as any).icon_url : '');
      const typeIconUrl = this.isImageUrl(vType.iconUrl) ? vType.iconUrl : (this.isImageUrl((vType as any).icon_url) ? (vType as any).icon_url : '');

      if (m.subModels && m.subModels.length > 0) {
        m.subModels.forEach(sm => {
          const subIconUrl = this.isImageUrl(sm.iconUrl) ? sm.iconUrl : (this.isImageUrl((sm as any).icon_url) ? (sm as any).icon_url : '');
          const chosenIconUrl = subIconUrl || modelIconUrl || typeIconUrl || '';

          dynamicList.push({
            id: `sub_${sm.id}`,
            name: sm.name || m.name || 'Vehicle Model',
            sub: m.name || 'Model',
            specs: `${sm.description || sm.machineClass || m.description || m.name || 'Standard specification'}${sm.horsePower ? ' • ' + sm.horsePower : ''}${sm.capacity ? ' • ' + sm.capacity : ''}`,
            icon: defaultEmoji,
            iconUrl: chosenIconUrl,
            subModelId: sm.id,
            modelId: m.id,
            typeId: vType.id,
            machineClass: sm.machineClass || m.name
          });
        });
      } else {
        const chosenIconUrl = modelIconUrl || typeIconUrl || '';
        dynamicList.push({
          id: `mod_${m.id}`,
          name: m.name || 'Vehicle Model',
          sub: m.name || 'Model',
          specs: m.description || m.name || 'Standard specification',
          icon: defaultEmoji,
          iconUrl: chosenIconUrl,
          subModelId: undefined,
          modelId: m.id,
          typeId: vType.id,
          machineClass: m.description || m.name
        });
      }
    });

    this.machineryModels = dynamicList;

    // Auto-select the first sub-vehicle / model option by default (index 0)
    if (this.machineryModels.length > 0) {
      this.selectMachineryOption(this.machineryModels[0]);
    }
  }

  getDefaultEmojiForType(vType?: VehicleType): string {
    if (!vType) return '🚗';
    const code = (vType.code || vType.name || '').toUpperCase();
    if (code.includes('CAR')) return '🚗';
    if (code.includes('AUTO')) return '🛺';
    if (code.includes('BIKE')) return '🏍️';
    return '🚜';
  }

  selectVehicleTypeCard(type: VehicleType): void {
    this.newVehicle.category = type.name;
    this.newVehicle.vehicleTypeId = type.id;
    this.newVehicle.vehicleModelId = undefined;
    this.newVehicle.vehicleSubModelId = undefined;

    this.newVehicle.machineryModel = '';
    this.newVehicle.machinerySubCategory = '';
    this.buildDynamicMachineryModelsList(type);
  }

  onContinueFromTypeView(): void {
    if (this.machineryModels && this.machineryModels.length > 0) {
      if (!this.newVehicle.vehicleModelId && !this.newVehicle.vehicleSubModelId) {
        this.selectMachineryOption(this.machineryModels[0]);
      }
      this.navigateTo('ADD_VEHICLE_MODEL');
    } else {
      this.navigateTo('ADD_VEHICLE_FORM');
    }
  }

  onImgError(event: Event): void {
    const target = event.target as HTMLImageElement;
    if (target && target.src !== this.defaultVehicleImage && !target.src.endsWith(this.defaultVehicleImage)) {
      target.src = this.defaultVehicleImage;
    }
  }

  isImageUrl(url?: string): boolean {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (trimmed.startsWith('data:image/') && trimmed.length > 500000) return false;
    return trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:image/') || trimmed.startsWith('assets/') || trimmed.startsWith('/');
  }


  selectMachineryOption(m: any): void {
    if (!m) return;
    this.newVehicle.machineryModel = m.name;
    this.newVehicle.machinerySubCategory = m.sub;
    this.newVehicle.vehicleName = m.sub && m.sub !== m.name ? `${m.sub} ${m.name}` : m.name;
    this.newVehicle.vehicleTypeId = m.typeId || this.newVehicle.vehicleTypeId;
    this.newVehicle.vehicleModelId = m.modelId;
    this.newVehicle.vehicleSubModelId = m.subModelId;
    if (m.machineClass) {
      this.newVehicle.machineClass = m.machineClass;
    }
  }

  isModelOptionSelected(m: any): boolean {
    if (!m) return false;
    if (m.subModelId && this.newVehicle.vehicleSubModelId) {
      return this.newVehicle.vehicleSubModelId === m.subModelId;
    }
    if (m.modelId && this.newVehicle.vehicleModelId) {
      return this.newVehicle.vehicleModelId === m.modelId;
    }
    return this.newVehicle.machineryModel === m.name;
  }

  loadPersistentVehicles(): void {
    const user = this.authService.currentUser();
    const driverId = this.driverProfile?.id;
    const userId = user?.id || this.driverProfile?.userId;

    if (!this.http) return;

    if (this.authService.getAccessToken()) {
      this.fetchVehiclesFromUrl(`${environment.serverApi}/api/v1/vehicles/me`, driverId, userId);
    } else if (driverId) {
      this.fetchVehiclesFromUrl(`${environment.serverApi}/api/v1/vehicles/driver/${driverId}`, driverId, userId);
    } else if (userId) {
      this.fetchVehiclesFromUrl(`${environment.serverApi}/api/v1/vehicles/user/${userId}`, driverId, userId);
    }
  }

  private fetchVehiclesFromUrl(url: string, driverId?: number, userId?: number): void {
    this.http.get<any>(url).subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped: DriverVehicle[] = res.data.map((item: any) => {
            const rawStatus = item.status || 'PENDING_VERIFICATION';
            let formattedStatus = rawStatus;
            if (rawStatus === 'PENDING_VERIFICATION' || rawStatus === 'UNDER_REVIEW' || rawStatus === 'Pending' || rawStatus === 'PENDING') {
              formattedStatus = 'Under Review';
            } else if (rawStatus === 'APPROVED') {
              formattedStatus = 'Approved';
            } else if (rawStatus === 'REJECTED') {
              formattedStatus = 'Rejected';
            }

            const existingLocal = this.vehiclesList.find(v => v.id === item.id || (v.regNumber && v.regNumber === item.regNumber));

            const rcFront = item.rcFrontUrl || '';
            const rcBack = item.rcBackUrl || '';
            const insurance = item.insuranceUrl || '';
            const photoFront = item.frontPhotoUrl || '';
            const photoSide = item.sidePhotoUrl || '';
            const photoRear = item.rearPhotoUrl || '';
            const photoCabin = item.cabinPhotoUrl || '';
            const photoEngine = item.enginePlatePhotoUrl || '';

            const isRegTemp = !item.regNumber || item.regNumber.startsWith('TN00TEMP') || item.regNumber.startsWith('TN-XX-TEMP');

            return {
              id: item.id,
              vehicleTypeId: item.vehicleTypeId,
              vehicleModelId: item.vehicleModelId,
              vehicleSubModelId: item.vehicleSubModelId,
              regNumber: isRegTemp ? '' : item.regNumber,
              vehicleName: item.vehicleName || item.machineryModel || 'Vehicle',
              category: item.category || item.vehicleTypeName || '',
              machineryModel: item.machineryModel || item.vehicleModelName || item.vehicleName,
              machinerySubCategory: item.machinerySubCategory || '',
              experience: item.experience || '',
              status: formattedStatus,
              isActive: item.isActive ?? false,
              fetchMode: item.fetchMode || 'MANUAL',
              mfgYear: item.mfgYear || '',
              machineClass: item.machineClass || '',
              chassisVin: item.chassisVin || '',
              engineSerial: item.engineSerial || '',
              powertrain: item.powertrain || '',
              isVahanSynced: isRegTemp ? false : (item.isVahanSynced ?? false),
              submittedOn: item.submittedOn || 'Recent',
              vehicleDescription: item.vehicleDescription || '',
              rejectionReason: item.rejectionReason,
              documents: {
                rcFront: { name: rcFront ? 'RC_Front.png' : '', url: rcFront, status: rcFront ? 'VERIFIED' : 'NOT_UPLOADED' },
                rcBack: { name: rcBack ? 'RC_Back.png' : '', url: rcBack, status: rcBack ? 'VERIFIED' : 'NOT_UPLOADED' },
                insurance: { policyNumber: item.insurancePolicyNumber, provider: item.insuranceProvider, name: insurance ? 'Insurance.pdf' : '', url: insurance, status: insurance ? 'VERIFIED' : 'NOT_UPLOADED' },
                photos: {
                  front: photoFront,
                  side: photoSide,
                  rear: photoRear,
                  cabin: photoCabin,
                  engineSerialPlate: photoEngine
                }
              }
            };
          });
          // Filter out blank unconfigured placeholder if configured vehicle exists
          const hasConfiguredVehicle = mapped.some(v => v.regNumber && v.regNumber.trim().length > 0);
          const finalVehicles = hasConfiguredVehicle
            ? mapped.filter(v => v.regNumber && v.regNumber.trim().length > 0)
            : mapped;

          this.vehiclesList = finalVehicles;

          // Strict approval classification: ONLY vehicles with APPROVED or ACTIVE status in DB are approved!
          const isApprovedVehicle = (st?: string) => {
            const s = (st || '').toUpperCase().trim();
            return s === 'APPROVED' || s === 'ACTIVE';
          };

          // Step 1: Ensure all non-approved vehicles NEVER have isActive = true and remain Under Review or Rejected!
          this.vehiclesList.forEach(v => {
            if (!isApprovedVehicle(v.status)) {
              v.isActive = false;
              if (v.status !== 'Rejected' && v.status !== 'REJECTED') {
                v.status = v.status === 'DRAFT' || this.missingVehicleInfo(v) ? 'DRAFT' : 'Under Review';
              }
            }
          });

          // Step 2: Only among vehicles that are truly approved by admin, pick ONE to be Active
          const approvedVehicles = this.vehiclesList.filter(v => isApprovedVehicle(v.status));

          if (approvedVehicles.length === 1) {
            approvedVehicles[0].isActive = true;
            approvedVehicles[0].status = 'Active';
            if (this.driverProfile) {
              this.driverProfile.selectedVehicleType = approvedVehicles[0].category;
              this.driverProfile.selectedMachineryModel = approvedVehicles[0].machineryModel || approvedVehicles[0].vehicleName;
            }
          } else if (approvedVehicles.length > 1) {
            const driverType = (this.driverProfile?.selectedVehicleType || '').toUpperCase().trim();
            const driverModel = (this.driverProfile?.selectedMachineryModel || '').toUpperCase().trim();

            let activeVehicle = approvedVehicles.find(v => {
              if (driverType && (v.category || '').toUpperCase().trim() === driverType) return true;
              if (driverModel && (v.machineryModel || v.vehicleName || '').toUpperCase().trim() === driverModel) return true;
              return false;
            });

            if (!activeVehicle) {
              activeVehicle = approvedVehicles.find(v => v.isActive) || approvedVehicles[0];
            }

            approvedVehicles.forEach(v => {
              if (v === activeVehicle) {
                v.isActive = true;
                v.status = 'Active';
                if (this.driverProfile) {
                  this.driverProfile.selectedVehicleType = v.category;
                  this.driverProfile.selectedMachineryModel = v.machineryModel || v.vehicleName;
                }
              } else {
                v.isActive = false;
                v.status = 'Approved';
              }
            });
          }
        } else {
          this.vehiclesList = [];
        }
        this.vehiclesLoaded = true;
        this.openRequestedVehicle();
      },
      error: () => { if (this.pendingDetails) alert('Could not load vehicles. Please retry from Home.'); }
    });
  }

  isSavingVehicle: boolean = false;

  readonly currentYear = new Date().getFullYear();
  readonly modelYears = Array.from({ length: this.currentYear - 1899 }, (_, i) => String(this.currentYear - i));
  readonly agreementTypes = ['Lease Agreement', 'Power of Attorney', 'Owner Permission Letter'];
  pickerVehicle: DriverVehicle | null = null;

  onPickerBackdrop(event: MouseEvent, dialog: HTMLDialogElement): void {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }

  openPicker(dialog: HTMLDialogElement, vehicle: DriverVehicle | null): void {
    this.pickerVehicle = vehicle;
    dialog.showModal();
    requestAnimationFrame(() => {
      const options = dialog.querySelector('.picker-options');
      if (options) options.scrollTop = 0;
      dialog.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
    });
  }

  chooseOption(dialog: HTMLDialogElement, value: string): void {
    if (this.pickerVehicle) this.pickerVehicle.mfgYear = value;
    else this.agreementForm.type = value;
    dialog.close();
  }

  vehicleLocked(vehicle?: DriverVehicle | null): boolean {
    return !!vehicle && (vehicle.isActive || ['APPROVED', 'ACTIVE'].includes(vehicle.status?.toUpperCase()));
  }

  private validateSubmission(vehicle: DriverVehicle): string {
    if (this.vehicleLocked(vehicle)) return 'Approved vehicle details are read-only.';
    const normalize = (value?: string) => (value || '').toUpperCase().replace(/[\s-]/g, '');
    const number = normalize(vehicle.regNumber);
    if (!number) return 'Please fill out the registration number.';
    if (!/^(?:[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/.test(number)) {
      return 'Enter a valid registration number, such as TN 22 AB 1234 or 24 BH 1234 AA.';
    }
    if (this.vehiclesList.some(other => other !== vehicle && (!vehicle.id || other.id !== vehicle.id)
        && normalize(other.regNumber) === number)) {
      return 'This registration number is already on your account. Edit the existing vehicle instead.';
    }
    vehicle.regNumber = number;
    if (vehicle.chassisVin && (vehicle.chassisVin.length !== 17 || /\s/.test(vehicle.chassisVin))) {
      return 'Chassis / VIN must be 17 characters without spaces.';
    }
    return this.missingVehicleInfo(vehicle);
  }

  private missingVehicleInfo(vehicle: DriverVehicle): string {
    if (!vehicle.regNumber?.trim()) return 'Please fill out the registration number.';
    if (!vehicle.machineClass?.trim()) return 'Please fill out the vehicle class.';
    if (!vehicle.chassisVin?.trim()) return 'Please fill out the chassis or VIN number.';
    const docs = vehicle.documents;
    if (!docs?.rcFront?.url || !docs.rcBack?.url) return 'Upload both sides of the registration certificate.';
    if (!docs.insurance?.url) return 'Upload the insurance document.';
    if (!docs.photos?.front) return 'Upload a front photo of the vehicle.';
    return '';
  }

  saveVehicleDetails(vehicle: DriverVehicle | null): void {
    if (!vehicle?.id || this.isSavingVehicle) return;
    this.vehicleValidationError = this.validateSubmission(vehicle);
    if (this.vehicleValidationError) return;
    this.isSavingVehicle = true;
    this.syncVehicleUpdateToBackend(vehicle);
  }

  openChangeModelView(v: DriverVehicle | null): void {
    if (!v || this.vehicleLocked(v)) return;
    this.vehicleValidationError = '';
    this.selectedVehicle = v;
    this.isEditingSelectedVehicle = true;
    Object.assign(this.newVehicle, v);
    this.navigateTo('ADD_VEHICLE_TYPE');
  }

  getDefaultEmojiForCategory(cat?: string): string {
    const c = (cat || '').toUpperCase();
    if (c.includes('CAR') || c.includes('CAB') || c.includes('TAXI')) return '🚗';
    if (c.includes('AUTO') || c.includes('RICKSHAW')) return '🛺';
    if (c.includes('BIKE') || c.includes('MOTO')) return '🏍️';
    if (c.includes('TRUCK') || c.includes('LORRY')) return '🚛';
    return '🚜';
  }

  fetchVahanDetails(targetVehicle?: DriverVehicle | null): void {
    const v = targetVehicle || (this.currentView === 'ADD_VEHICLE_FORM' ? this.newVehicle : (this.selectedVehicle || this.newVehicle));
    if (!v || !v.regNumber || v.regNumber.trim().length < 4) {
      this.vehicleValidationError = 'Please enter a valid Registration Number before fetching VAHAN details.';
      return;
    }

    this.isFetchingVahan = true;
    this.vehicleValidationError = '';
    const cleanReg = v.regNumber.trim().toUpperCase().replace(/\s+/g, '');

    this.http.get<any>(`${environment.serverApi}/api/v1/vehicle-masters/vahan-lookup/${cleanReg}`).subscribe({
      next: (res) => {
        this.isFetchingVahan = false;
        if (res && res.success && res.data) {
          const d = res.data;
          v.mfgYear = d.mfgYear || v.mfgYear || '';
          v.machineClass = d.machineClass || v.machineClass || '';
          v.chassisVin = d.chassisVin || v.chassisVin || '';
          v.engineSerial = d.engineSerial || v.engineSerial || '';
          v.powertrain = d.powertrain || v.powertrain || '';
          v.isVahanSynced = true;
          v.fetchMode = 'AUTO_VAHAN';
          this.vahanFetchMessage = '✓ VAHAN details synced successfully!';
          setTimeout(() => this.vahanFetchMessage = '', 4000);
        } else {
          this.lookupUnavailable();
        }
      },
      error: () => {
        this.isFetchingVahan = false;
        this.lookupUnavailable();
      }
    });
  }

  private lookupUnavailable(): void {
    this.vehicleValidationError = 'VAHAN lookup unavailable. Enter the details from your RC.';
  }

  get filteredVehicles(): DriverVehicle[] {
    if (this.vehicleFilter === 'ALL') return this.vehiclesList;
    if (this.vehicleFilter === 'Approved') {
      return this.vehiclesList.filter(v => v.status === 'Approved' || v.status === 'APPROVED' || v.status === 'Active');
    }
    if (this.vehicleFilter === 'Pending') {
      return this.vehiclesList.filter(v => v.status === 'Under Review' || v.status === 'UNDER_REVIEW' || v.status === 'PENDING_VERIFICATION' || v.status === 'Pending');
    }
    if (this.vehicleFilter === 'Rejected') {
      return this.vehiclesList.filter(v => v.status === 'Rejected' || v.status === 'REJECTED');
    }
    return this.vehiclesList;
  }

  get approvedVehiclesCount(): number {
    return this.vehiclesList.filter(v => v.status === 'Approved' || v.status === 'APPROVED' || v.status === 'Active').length;
  }

  get pendingVehiclesCount(): number {
    return this.vehiclesList.filter(v => v.status === 'Under Review' || v.status === 'UNDER_REVIEW' || v.status === 'PENDING_VERIFICATION' || v.status === 'Pending').length;
  }

  get rejectedVehiclesCount(): number {
    return this.vehiclesList.filter(v => v.status === 'Rejected' || v.status === 'REJECTED').length;
  }


  activateVehicle(vehicle: DriverVehicle, event?: Event): void {
    const s = (vehicle.status || '').toUpperCase().trim();
    if (s !== 'APPROVED' && s !== 'ACTIVE') {
      alert('Only approved vehicles can be activated. This vehicle is currently Under Review.');
      return;
    }
    this.openActivateModal(vehicle, event);
  }

  openActivateModal(vehicle: DriverVehicle, event?: Event): void {
    if (event) event.stopPropagation();
    this.activatingVehicle = vehicle;
    this.showActivateVehicleModal = true;
  }

  closeActivateModal(): void {
    this.showActivateVehicleModal = false;
    this.activatingVehicle = null;
    this.isActivatingVehicle = false;
  }

  confirmVehicleActivation(): void {
    if (!this.activatingVehicle || this.isActivatingVehicle) return;
    this.isActivatingVehicle = true;
    const target = this.activatingVehicle;

    const performLocalActivation = () => {
      this.vehiclesList.forEach(v => {
        v.isActive = false;
        if (v.status === 'Active' || v.status === 'ACTIVE' || v.status === 'Approved' || v.status === 'APPROVED') {
          v.status = 'Approved';
        }
      });
      target.isActive = true;
      target.status = 'Active';
      if (this.selectedVehicle) {
        if (this.selectedVehicle.id === target.id) {
          this.selectedVehicle.isActive = true;
          this.selectedVehicle.status = 'Active';
        } else {
          this.selectedVehicle.isActive = false;
          this.selectedVehicle.status = 'Approved';
        }
      }

      this.driverService.updateProfile({
        selectedVehicleType: target.category,
        selectedMachineryModel: target.machineryModel || target.vehicleName
      }).subscribe({
        next: () => {
          if (this.driverProfile) {
            this.driverProfile.selectedVehicleType = target.category;
            this.driverProfile.selectedMachineryModel = target.machineryModel || target.vehicleName;
          }
        }
      });
      this.closeActivateModal();
    };

    if (this.http && target.id) {
      this.http.post<any>(`${environment.serverApi}/api/v1/vehicles/${target.id}/activate`, {}).subscribe({
        next: () => performLocalActivation(),
        error: () => performLocalActivation()
      });
    } else {
      performLocalActivation();
    }
  }

  hasUploadedPhotos(vehicle: DriverVehicle | null): boolean {
    if (!vehicle || !vehicle.documents || !vehicle.documents.photos) return false;
    const p = vehicle.documents.photos;
    return !!p.front;
  }

  getUploadedPhotosCount(vehicle: DriverVehicle | null): number {
    if (!vehicle || !vehicle.documents || !vehicle.documents.photos) return 0;
    const p = vehicle.documents.photos;
    let count = 0;
    if (p.front) count++;
    if (p.side) count++;
    if (p.rear) count++;
    if (p.cabin) count++;
    if (p.engineSerialPlate) count++;
    return count;
  }

  reuploadDocument(docType: 'rc' | 'insurance' | 'photos'): void {
    if (this.vehicleLocked(this.selectedVehicle)) return;
    this.isEditingSelectedVehicle = true;
    if (docType === 'rc') {
      this.rcForm.regNumber = this.selectedVehicle?.regNumber || '';
      this.rcForm.frontPreview = this.selectedVehicle?.documents?.rcFront?.url || '';
      this.rcForm.backPreview = this.selectedVehicle?.documents?.rcBack?.url || '';
      this.navigateTo('UPLOAD_VEHICLE_RC');
    } else if (docType === 'insurance') {
      this.insuranceForm.policyNumber = this.selectedVehicle?.documents?.insurance?.policyNumber || '';
      this.insuranceForm.providerName = this.selectedVehicle?.documents?.insurance?.provider || '';
      this.insuranceForm.previewUrl = this.selectedVehicle?.documents?.insurance?.url || '';
      this.navigateTo('UPLOAD_VEHICLE_INSURANCE');
    } else if (docType === 'photos') {
      this.photosForm.front = this.selectedVehicle?.documents?.photos?.front || '';
      this.photosForm.side = this.selectedVehicle?.documents?.photos?.side || '';
      this.photosForm.rear = this.selectedVehicle?.documents?.photos?.rear || '';
      this.photosForm.cabin = this.selectedVehicle?.documents?.photos?.cabin || '';
      this.photosForm.engineSerial = this.selectedVehicle?.documents?.photos?.engineSerialPlate || '';
      this.navigateTo('UPLOAD_VEHICLE_PHOTOS');
    }
  }

  openVehicleDocumentUpload(type: 'RC' | 'INSURANCE' | 'AGREEMENT' | 'PHOTOS'): void {
    if (this.vehicleLocked(this.selectedVehicle)) return;
    if (!this.selectedVehicle) {
      this.isEditingSelectedVehicle = false;
    }
    if (type === 'RC') {
      this.rcForm.regNumber = this.selectedVehicle?.regNumber || this.newVehicle.regNumber || '';
      this.navigateTo('UPLOAD_VEHICLE_RC');
    }
    else if (type === 'INSURANCE') this.navigateTo('UPLOAD_VEHICLE_INSURANCE');
    else if (type === 'AGREEMENT') this.navigateTo('UPLOAD_VEHICLE_AGREEMENT');
    else if (type === 'PHOTOS') this.navigateTo('UPLOAD_VEHICLE_PHOTOS');
  }

  goBackFromDocUpload(): void {
    if (this.isEditingSelectedVehicle && this.selectedVehicle) {
      this.navigateTo('VEHICLE_DETAILS');
    } else {
      this.navigateTo('ADD_VEHICLE_FORM');
    }
  }

  openVehicleDetails(vehicle: DriverVehicle): void {
    this.selectedVehicle = vehicle;
    this.navigateTo('VEHICLE_DETAILS');
  }

  startAddVehicleFlow(): void {
    this.isEditingSelectedVehicle = false;
    this.vehicleValidationError = '';
    this.loadVehicleMasterCatalog();
    this.selectedVehicle = null;
    this.newVehicle = { vehicleDescription: '', regNumber: '', documents: { photos: {} }, isActive: false, status: 'DRAFT' } as DriverVehicle;

    this.rcForm = { regNumber: '', frontName: '', frontPreview: '', backName: '', backPreview: '' };
    this.insuranceForm = { policyNumber: '', providerName: '', fileName: '', previewUrl: '' };
    this.agreementForm = { type: 'Lease Agreement', regNumber: '', fileName: '', previewUrl: '' };
    this.photosForm = { front: '', side: '', rear: '', cabin: '', engineSerial: '' };

    this.navigateTo('ADD_VEHICLE_TYPE');
  }



  triggerUploadModal(slot: string): void {
    this.activeVehicleUploadSlot = slot;
    this.showPhotoModal = true;
  }

  onVehicleDocCaptured(file: File): void {
    const slot = this.activeVehicleUploadSlot;
    this.activeVehicleUploadSlot = '';
    this.showPhotoModal = false;
    const driverId = this.driverProfile?.id;
    if (!driverId) { alert('Please load your driver profile first.'); return; }
    this.documentService.uploadDocument(file,slot,'DRIVER',driverId).subscribe({
      next: res => {
      if (!res?.data?.id) { alert('Document upload failed'); return; }
      const url = this.documentService.downloadUrl(res.data.id);

      if (slot === 'RC_FRONT') {
        this.rcForm.frontName = file.name;
        this.rcForm.frontPreview = url;
      } else if (slot === 'RC_BACK') {
        this.rcForm.backName = file.name;
        this.rcForm.backPreview = url;
      } else if (slot === 'INSURANCE') {
        this.insuranceForm.fileName = file.name;
        this.insuranceForm.previewUrl = url;
      } else if (slot === 'AGREEMENT') {
        this.agreementForm.fileName = file.name;
        this.agreementForm.previewUrl = url;
      } else if (slot === 'PHOTO_FRONT') {
        this.photosForm.front = url;
      } else if (slot === 'PHOTO_SIDE') {
        this.photosForm.side = url;
      } else if (slot === 'PHOTO_REAR') {
        this.photosForm.rear = url;
      } else if (slot === 'PHOTO_CABIN') {
        this.photosForm.cabin = url;
      } else if (slot === 'PHOTO_ENGINE') {
        this.photosForm.engineSerial = url;
      }
      },
      error: ()=> alert('Document upload failed. Please retry.')
    });
  }

  saveRcDocument(): void {
    if (this.rcForm.regNumber) {
      this.newVehicle.regNumber = this.rcForm.regNumber;
    }
    const docObj = {
      rcFront: {
        name: this.rcForm.frontName || 'RC_Front.png',
        url: this.rcForm.frontPreview || '',
        status: (this.rcForm.frontPreview ? 'UNDER_REVIEW' : 'NOT_UPLOADED') as 'UNDER_REVIEW' | 'NOT_UPLOADED'
      },
      rcBack: {
        name: this.rcForm.backName || 'RC_Back.png',
        url: this.rcForm.backPreview || '',
        status: (this.rcForm.backPreview ? 'UNDER_REVIEW' : 'NOT_UPLOADED') as 'UNDER_REVIEW' | 'NOT_UPLOADED'
      }
    };
    if (this.newVehicle.documents) {
      this.newVehicle.documents.rcFront = docObj.rcFront;
      this.newVehicle.documents.rcBack = docObj.rcBack;
    }
    if (this.selectedVehicle) {
      if (!this.selectedVehicle.documents) this.selectedVehicle.documents = {};
      this.selectedVehicle.regNumber = this.rcForm.regNumber;
      this.selectedVehicle.documents.rcFront = docObj.rcFront;
      this.selectedVehicle.documents.rcBack = docObj.rcBack;
      this.selectedVehicle.status = 'DRAFT';
      this.vehicleValidationError = '';
    }
    this.goBackFromDocUpload();
  }

  saveInsuranceDocument(): void {
    const insObj = {
      name: this.insuranceForm.fileName || 'Insurance.pdf',
      url: this.insuranceForm.previewUrl || '',
      policyNumber: this.insuranceForm.policyNumber || '',
      provider: this.insuranceForm.providerName || '',
      status: (this.insuranceForm.previewUrl ? 'UNDER_REVIEW' : 'NOT_UPLOADED') as 'UNDER_REVIEW' | 'NOT_UPLOADED'
    };
    if (this.newVehicle.documents) {
      this.newVehicle.documents.insurance = insObj;
    }
    if (this.selectedVehicle) {
      if (!this.selectedVehicle.documents) this.selectedVehicle.documents = {};
      this.selectedVehicle.documents.insurance = insObj;
      this.selectedVehicle.status = 'DRAFT';
      this.vehicleValidationError = '';
    }
    this.goBackFromDocUpload();
  }

  saveAgreementDocument(): void {
    const agrObj = {
      name: this.agreementForm.fileName || 'Agreement.pdf',
      url: this.agreementForm.previewUrl || '',
      agreementType: this.agreementForm.type,
      regNumber: this.agreementForm.regNumber,
      status: (this.agreementForm.previewUrl ? 'UNDER_REVIEW' : 'NOT_UPLOADED') as 'UNDER_REVIEW' | 'NOT_UPLOADED'
    };
    if (this.newVehicle.documents) {
      this.newVehicle.documents.agreement = agrObj;
    }
    if (this.selectedVehicle) {
      if (!this.selectedVehicle.documents) this.selectedVehicle.documents = {};
      this.selectedVehicle.documents.agreement = agrObj;
      this.selectedVehicle.status = 'DRAFT';
      this.vehicleValidationError = '';
    }
    this.goBackFromDocUpload();
  }

  savePhotosDocument(): void {
    const photosObj = {
      front: this.photosForm.front || '',
      side: this.photosForm.side || '',
      rear: this.photosForm.rear || '',
      cabin: this.photosForm.cabin || '',
      engineSerialPlate: this.photosForm.engineSerial || ''
    };
    if (this.newVehicle.documents) {
      this.newVehicle.documents.photos = photosObj;
    }
    if (this.selectedVehicle) {
      if (!this.selectedVehicle.documents) this.selectedVehicle.documents = {};
      this.selectedVehicle.documents.photos = photosObj;
      this.selectedVehicle.status = 'DRAFT';
      this.vehicleValidationError = '';
    }
    this.goBackFromDocUpload();
  }

  notifyAdminForReverification(vehicle: DriverVehicle): void {
    if (!vehicle) return;
    const driverName = this.driverProfile?.fullName || 'Driver';
    const regNum = vehicle.regNumber || 'Equipment';

    const notifyPayload = {
      title: 'Vehicle Re-verification Request',
      message: `${driverName} re-submitted documents for vehicle ${vehicle.vehicleName || 'Equipment'} (${regNum}) for re-approval.`,
      notificationType: 'VEHICLE',
      deepLink: '/admin/approvals'
    };

    if (this.http) {
      this.http.post(`${environment.serverApi}/api/v1/notifications/notify-admin`, notifyPayload).subscribe({
        next: () => console.log('Admin notified of vehicle re-verification request'),
        error: (err) => console.warn('Admin notification error:', err)
      });
    }
  }


  syncVehicleUpdateToBackend(vehicle: DriverVehicle): void {
    if (!vehicle || !vehicle.id || !this.http || this.vehicleLocked(vehicle)) return;
    const body = {
      vehicleTypeId: vehicle.vehicleTypeId,
      vehicleModelId: vehicle.vehicleModelId,
      vehicleSubModelId: vehicle.vehicleSubModelId,
      vehicleName: vehicle.vehicleName || vehicle.machineryModel || 'Vehicle',
      category: vehicle.category,
      machineryModel: vehicle.machineryModel || vehicle.vehicleName,
      machinerySubCategory: vehicle.machinerySubCategory,
      regNumber: vehicle.regNumber,
      mfgYear: vehicle.mfgYear,
      machineClass: vehicle.machineClass,
      chassisVin: vehicle.chassisVin,
      engineSerial: vehicle.engineSerial,
      powertrain: vehicle.powertrain,
      vehicleDescription: vehicle.vehicleDescription,
      rcFrontUrl: vehicle.documents?.rcFront?.url || '',
      rcBackUrl: vehicle.documents?.rcBack?.url || '',
      insurancePolicyNumber: vehicle.documents?.insurance?.policyNumber?.trim(),
      insuranceProvider: vehicle.documents?.insurance?.provider?.trim(),
      insuranceUrl: vehicle.documents?.insurance?.url || '',
      frontPhotoUrl: vehicle.documents?.photos?.front || '',
      sidePhotoUrl: vehicle.documents?.photos?.side || '',
      rearPhotoUrl: vehicle.documents?.photos?.rear || '',
      cabinPhotoUrl: vehicle.documents?.photos?.cabin || '',
      enginePlatePhotoUrl: vehicle.documents?.photos?.engineSerialPlate || '',
      status: 'UNDER_REVIEW',
      rejectionReason: null
    };
    this.http.put<any>(`${environment.serverApi}/api/v1/vehicles/${vehicle.id}`, body).subscribe({
      next: res => {
        this.isSavingVehicle = false;
        if (!res?.success || res.data?.status !== 'UNDER_REVIEW') {
          this.vehicleValidationError = 'Vehicle was not submitted. Check the details and documents.';
          return;
        }
        Object.assign(vehicle, res.data, { status: 'Under Review', isActive: false });
        this.driverService.clearAccess();
        this.notifyAdminForReverification(vehicle);
        this.router.navigate(['/dashboard'], {replaceUrl:true});
      },
      error: err => {
        this.isSavingVehicle = false;
        this.vehicleValidationError = err.error?.message || 'Submission failed. Please try again.';
      }
    });
  }

  submitVehicleVerification(): void {
    if (this.isSubmittingVehicle) return;

    this.vehicleValidationError = '';

    this.vehicleValidationError = this.validateSubmission(this.newVehicle);
    if (this.vehicleValidationError) return;
    this.isSubmittingVehicle = true;

    this.newVehicle.status = 'DRAFT';

    this.newVehicle.isActive = false;

    // Save new vehicle to backend database
    const user = this.authService.currentUser();
    const userId = this.driverProfile?.userId || user?.id;
    const driverName = this.driverProfile?.fullName || this.editForm.fullName;
    const driverPhone = this.driverProfile?.phone || this.editForm.phone;

    // Find if we are updating an existing vehicle (e.g. placeholder with blank regNumber or selected vehicle)
    const existingBlank = this.vehiclesList.find(v => !this.vehicleLocked(v) && (!v.regNumber || !v.regNumber.trim()) && v.id);
    const targetVehicleId = (this.newVehicle.id && typeof this.newVehicle.id === 'number' && this.newVehicle.id < 1000000000)
      ? this.newVehicle.id
      : (existingBlank?.id || (this.isEditingSelectedVehicle && this.selectedVehicle?.id ? this.selectedVehicle.id : null));

    const vehicleDbPayload = {
      userId: userId,
      driverId: this.driverProfile?.id,
      vehicleTypeId: this.newVehicle.vehicleTypeId,
      vehicleModelId: this.newVehicle.vehicleModelId,
      vehicleSubModelId: this.newVehicle.vehicleSubModelId,
      regNumber: this.newVehicle.regNumber,
      vehicleName: this.newVehicle.vehicleName || this.newVehicle.machineryModel || 'Vehicle',
      category: this.newVehicle.category,
      machineryModel: this.newVehicle.machineryModel,
      machinerySubCategory: this.newVehicle.machinerySubCategory,
      experience: this.newVehicle.experience,
      mfgYear: this.newVehicle.mfgYear,
      machineClass: this.newVehicle.machineClass,
      chassisVin: this.newVehicle.chassisVin,
      engineSerial: this.newVehicle.engineSerial,
      powertrain: this.newVehicle.powertrain,
      status: 'UNDER_REVIEW',
      isActive: false,
      fetchMode: this.newVehicle.fetchMode,
      submittedOn: new Date().toLocaleDateString(),
      vehicleDescription: this.newVehicle.vehicleDescription,
      driverName: driverName,
      driverPhone: driverPhone,
      rcFrontUrl: this.newVehicle.documents?.rcFront?.url || '',
      rcBackUrl: this.newVehicle.documents?.rcBack?.url || '',
      insurancePolicyNumber: this.newVehicle.documents?.insurance?.policyNumber?.trim(),
      insuranceProvider: this.newVehicle.documents?.insurance?.provider?.trim(),
      insuranceUrl: this.newVehicle.documents?.insurance?.url || '',
      frontPhotoUrl: this.newVehicle.documents?.photos?.front || '',
      sidePhotoUrl: this.newVehicle.documents?.photos?.side || '',
      rearPhotoUrl: this.newVehicle.documents?.photos?.rear || '',
      cabinPhotoUrl: this.newVehicle.documents?.photos?.cabin || '',
      enginePlatePhotoUrl: this.newVehicle.documents?.photos?.engineSerialPlate || ''
    };

    const saveRequest$ = targetVehicleId
      ? this.http.put<any>(`${environment.serverApi}/api/v1/vehicles/${targetVehicleId}`, vehicleDbPayload)
      : this.http.post<any>(`${environment.serverApi}/api/v1/vehicles`, vehicleDbPayload);

    saveRequest$.subscribe({
      next: (res) => {
        this.isSubmittingVehicle = false;
        const savedData = res?.data;
        if (!savedData?.id || savedData.status !== 'UNDER_REVIEW') {
          this.vehicleValidationError = 'Vehicle not submitted. Check the registration and documents.';
          return;
        }
        this.driverService.clearAccess();
        const savedId = savedData.id;
        this.newVehicle.id = savedId;
        this.newVehicle.submittedOn = savedData.submittedOn;
        this.newVehicle.status = 'Under Review';

        // Update in-memory list: update existing if present, else prepend
        const existingIdx = this.vehiclesList.findIndex(v => v.id === savedId || (!v.regNumber && v.id === targetVehicleId));
        if (existingIdx >= 0) {
          this.vehiclesList[existingIdx] = { ...this.vehiclesList[existingIdx], ...this.newVehicle, id: savedId };
        } else {
          this.vehiclesList.unshift({ ...this.newVehicle, id: savedId });
        }

        // Send Admin Notification to notify admin user of new vehicle registration
        const notifyPayload = {
          title: 'New Vehicle Registration',
          message: `${driverName} submitted a new vehicle for review (${this.newVehicle.vehicleName || 'Equipment'} - Reg: ${this.newVehicle.regNumber}).`,
          notificationType: 'VEHICLE',
          deepLink: '/admin/approvals'
        };

        this.http.post(`${environment.serverApi}/api/v1/notifications/notify-admin`, notifyPayload).subscribe({
          next: () => console.log('Admin notified of new vehicle registration'),
          error: (err) => console.warn('Admin notification error:', err)
        });

        this.router.navigate(['/dashboard'], {replaceUrl:true});
      },
      error: (err) => {
        this.isSubmittingVehicle = false;
        console.error('POST vehicle to backend failed:', err);
        const detailMsg = err?.error?.message || err?.message || 'Database error occurred. Please try again.';
        this.vehicleValidationError = `Submission Failed: ${detailMsg}`;
      }
    });
  }

  getCleanDocName(doc?: VehicleDocumentRef, defaultName: string = 'Document.png'): string {
    if (!doc || !doc.url || !doc.url.trim()) return 'Not Attached';
    if (doc.name && !doc.name.startsWith('data:')) {
      return doc.name;
    }
    return defaultName;
  }

  viewVehicleDocument(title: string, docUrl?: string): void {
    if (!docUrl || !docUrl.trim()) return;
    const isImg = docUrl.startsWith('data:image') || docUrl.endsWith('.jpg') || docUrl.endsWith('.png') || docUrl.endsWith('.jpeg') || docUrl.startsWith('http');
    this.activeDocViewer = { title, url: docUrl, isImage: isImg };
  }

  closeVehicleDocumentViewer(): void {
    this.activeDocViewer = null;
  }

  isSameDocType(docTypeKey: string, backendDocType: string): boolean {
    if (!docTypeKey || !backendDocType) return false;
    const key = docTypeKey.toUpperCase().trim();
    const bType = backendDocType.toUpperCase().trim();

    if (key === bType) return true;
    if (key === 'AADHAAR' && (bType.includes('AADHAAR') || bType.includes('GOVERNMENT ID'))) return true;
    if (key === 'LICENSE' && (bType.includes('LICENSE') || bType.includes('DRIVING'))) return true;
    if (key === 'PAN' && bType.includes('PAN')) return true;
    if (key === 'RC' && (bType.includes('RC') || bType.includes('EQUIPMENT') || bType.includes('VEHICLE'))) return true;
    if (key === 'PHOTO' && (bType.includes('PHOTO') || bType.includes('PROFILE'))) return true;
    if (key === 'INSURANCE' && bType.includes('INSURANCE')) return true;
    return bType.includes(key) || key.includes(bType);
  }

  profileLoading = true;

  loadProfile(): void {
    this.profileLoading = true;
    const user = this.authService.currentUser();
    if (user) {
      this.editForm.fullName = /^Driver \(\d+\)$/i.test(user.fullName || '') ? '' : user.fullName || '';
      this.editForm.phone = user.phone || '';
      this.editForm.email = user.email || '';
    }

    this.driverService.getProfile().subscribe({
      next: (res) => {
        this.profileLoading = false;
        const data = res?.data || res;
        if (data && (data.id || data.fullName || data.phone)) {
          this.driverProfile = data;
          this.routeFleet();
          this.editForm.fullName = data.fullName || this.editForm.fullName || '';
          this.editForm.phone = data.phone || user?.phone || this.editForm.phone || '';
          this.editForm.email = data.email || user?.email || this.editForm.email || '';
          this.editForm.dob = data.dob || '';
          this.editForm.gender = data.gender || '';
          this.editForm.address = data.address || '';
          this.editForm.city = data.city || '';
          this.editForm.profilePhotoUrl = data.profilePhotoUrl || '';
          if (data.preferredLanguage) {
            this.selectedLanguage = data.preferredLanguage;
          }
          if (data.totalJobs != null) {
            this.totalJobsCount = data.totalJobs;
          } else if (data.jobsCount != null) {
            this.totalJobsCount = data.jobsCount;
          } else if (data.completedJobs != null) {
            this.totalJobsCount = data.completedJobs;
          }
        }
        this.loadBackendDocuments();
        this.loadPersistentVehicles();
        this.loadTotalJobs();
      },
      error: () => {
        this.profileLoading = false;
        this.loadBackendDocuments();
        this.loadPersistentVehicles();
        this.loadTotalJobs();
      }
    });

    this.driverService.getPreferences().subscribe({
      next: (res) => {
        const pref = res?.data || res;
        if (pref && pref.pushEnabled != null) {
          this.notificationsEnabled = pref.pushEnabled ?? true;
        }
      }
    });
  }

  loadTotalJobs(): void {
    // 1. Fetch from driver earnings summary API (which calculates completed bookings)
    this.driverService.getEarningsSummary().subscribe({
      next: (res) => {
        if (res && res.success && res.data && res.data.totalJobs != null) {
          this.totalJobsCount = res.data.totalJobs;
        }
      }
    });

    // 2. Cross-verify with driver's actual job history list
    this.bookingService.getMyJobHistory().subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data)) {
          const completedJobs = res.data.filter((j: any) => j.status === 'COMPLETED').length;
          if (completedJobs > this.totalJobsCount) {
            this.totalJobsCount = completedJobs;
          } else if (this.totalJobsCount === 0 && res.data.length > 0) {
            this.totalJobsCount = res.data.length;
          }
        }
      }
    });
  }

  getDriverExperience(): string {
    if (this.driverProfile?.experience) return this.driverProfile.experience;
    if (this.driverProfile?.experienceYears != null) return `${this.driverProfile.experienceYears}`;
    if (this.vehiclesList && this.vehiclesList.length > 0) {
      const v = this.vehiclesList.find(veh => veh.experience);
      if (v?.experience) return v.experience;
    }
    return '—';
  }

  loadBackendDocuments(): void {
    const driverId = this.driverProfile?.id;
    if (!driverId) return;
    this.documentService.getDocumentsForEntity('DRIVER', driverId).subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
          const vehicleDocTypes = ['RC', 'VEHICLE_RC', 'INSURANCE', 'VEHICLE_INSURANCE', 'PHOTO', 'VEHICLE_PHOTO', 'AGREEMENT', 'PERMIT', 'FITNESS'];
          res.data.forEach((doc: any) => {
            const docTypeUpper = (doc.documentType || '').toUpperCase();
            if (vehicleDocTypes.some(vt => docTypeUpper.includes(vt))) {
              return; // Do not display vehicle-related documents under My Documents
            }
            const matchIndex = this.documentsList.findIndex(
              d => this.isSameDocType(d.docTypeKey, doc.documentType)
            );
            const downloadLink = this.documentService.downloadUrl(doc.id);
            const docObj: DocumentItem = {
              id: doc.id,
              docTypeKey: doc.documentType || 'DOC',
              title: this.getDocTitle(doc.documentType),
              status: 'UNDER_REVIEW',
              docNumber: doc.documentNumber || 'DOC-' + doc.id,
              expiryDate: 'Oct 12, 2027',
              issuingAuthority: 'Government Authority',
              submittedOn: new Date(doc.createdAt || Date.now()).toLocaleDateString(),
              fileName: doc.fileName,
              fileUrl: downloadLink
            };
            if (matchIndex >= 0) {
              docObj.docTypeKey = this.documentsList[matchIndex].docTypeKey;
              docObj.title = this.documentsList[matchIndex].title;
              this.documentsList[matchIndex] = docObj;
            } else {
              this.documentsList.push(docObj);
            }
          });
        }
      }
    });
  }

  getDocTitle(key: string): string {
    switch ((key || '').toUpperCase()) {
      case 'AADHAAR': return 'Aadhaar Card';
      case 'LICENSE': return 'Driving License';
      case 'PAN': return 'PAN Card';
      case 'RC': return 'Vehicle RC';
      case 'PHOTO': return 'Photo';
      case 'INSURANCE': return 'Insurance';
      default: return key || 'Document';
    }
  }

  private documentReturn?: { view: ProfileSubView; top: number; index: number };
  private scrollFrame = 0;

  navigateTo(view: ProfileSubView): void {
    if (view === 'TERMS') {
      this.router.navigate(['/terms']);
      return;
    }
    if (view === 'PRIVACY') {
      this.router.navigate(['/privacy']);
      return;
    }
    if (view === 'LANGUAGE') {
      this.openLanguageModal();
      return;
    }
    const vehicleForm = this.currentView === 'ADD_VEHICLE_FORM' || this.currentView === 'VEHICLE_DETAILS';
    if (vehicleForm && view.startsWith('UPLOAD_VEHICLE_')) {
      const index = ['UPLOAD_VEHICLE_RC','UPLOAD_VEHICLE_INSURANCE','UPLOAD_VEHICLE_PHOTOS','UPLOAD_VEHICLE_AGREEMENT'].indexOf(view);
      const anchor = document.querySelectorAll('.profile-content .eq-doc-row')[index];
      if (anchor) this.documentReturn = { view: this.currentView, index, top: anchor.getBoundingClientRect().top };
    }
    this.currentView = view;
    if (view === 'MY_VEHICLES' || view === 'MAIN') {
      this.loadPersistentVehicles();
    }
    if (typeof window === 'undefined') return;
    const restore = this.documentReturn?.view === view ? this.documentReturn : undefined;
    if (!view.startsWith('UPLOAD_VEHICLE_')) this.documentReturn = undefined;
    cancelAnimationFrame(this.scrollFrame);
    if (restore) this.fleetView.detectChanges();
    this.scrollFrame = requestAnimationFrame(() => {
      const anchor = restore && document.querySelectorAll('.profile-content .eq-doc-row')[restore.index];
      if (restore && anchor) {
        let parent = anchor.parentElement;
        while (parent) {
          if (parent.scrollHeight > parent.clientHeight && /auto|scroll|overlay/.test(getComputedStyle(parent).overflowY)) {
            parent.scrollTop += anchor.getBoundingClientRect().top - restore.top;
            return;
          }
          parent = parent.parentElement;
        }
        window.scrollBy(0, anchor.getBoundingClientRect().top - restore.top);
        return;
      }
      window.scrollTo(0, 0);
      document.querySelectorAll('body, .profile-container, .main-content, .app-container, main').forEach(el => el.scrollTop = 0);
    });
  }

  pendingProfilePhotoFile: File | null = null;
  pendingProfilePhotoPreview: string = '';
  isUploadingProfilePhoto: boolean = false;

  openProfilePhotoScreen(): void {
    this.pendingProfilePhotoFile = null;
    this.pendingProfilePhotoPreview = '';
    this.navigateTo('PROFILE_PHOTO');
  }

  onProfilePhotoFileChange(event: any): void {
    const file = event?.target?.files?.[0];
    if (!file) return;
    this.pendingProfilePhotoFile = file;
    if (this.pendingProfilePhotoPreview) URL.revokeObjectURL(this.pendingProfilePhotoPreview);
    this.pendingProfilePhotoPreview = URL.createObjectURL(file);
  }

  submitProfilePhoto(): void {
    if (!this.pendingProfilePhotoFile || this.isUploadingProfilePhoto) return;
    const driverId = this.driverProfile?.id;
    if (!driverId) { alert('Please load your driver profile first.'); return; }
    this.isUploadingProfilePhoto = true;
    this.documentService.uploadDocument(this.pendingProfilePhotoFile, 'PHOTO', 'DRIVER', driverId).subscribe({
      next: (res) => {
        this.isUploadingProfilePhoto = false;
        if (res.success && res.data) {
          const downloadUrl = this.documentService.downloadUrl(res.data.id);
          this.editForm.profilePhotoUrl = downloadUrl;
          this.driverService.updateProfile({ ...this.editForm, profilePhotoUrl: downloadUrl }).subscribe({
            next: (uRes) => {
              if (uRes.success) this.driverProfile = uRes.data;
            }
          });
          this.navigateTo('MAIN');
        }
      },
      error: () => {
        this.isUploadingProfilePhoto = false;
      }
    });
  }

  bankSearchQuery: string = '';

  get filteredBankOptions(): string[] {
    const q = (this.bankSearchQuery || '').trim().toLowerCase();
    if (!q) return this.bankNameOptions;
    return this.bankNameOptions.filter(b => b.toLowerCase().includes(q));
  }

  showBankDropdown: boolean = false;
  bankAccounts: any[] = [];
  openBankMenuId: number | null = null;
  isSubmittingBank: boolean = false;
  bankFormError: string = '';
  bankForm = {
    bankName: 'HDFC Bank',
    accountHolderName: '',
    accountNumberMasked: '',
    ifscCode: '',
    upiId: '',
    isPrimary: false
  };
  bankNameOptions = [
    'HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank',
    'Kotak Mahindra Bank', 'Punjab National Bank', 'Bank of Baroda',
    'Canara Bank', 'UPI Account', 'Other Bank'
  ];

  openBankDetails(): void {
    this.openBankMenuId = null;
    this.loadBankAccounts();
    this.navigateTo('BANK_DETAILS');
  }

  loadBankAccounts(): void {
    this.driverService.getBankAccounts().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.bankAccounts = res.data;
        }
      }
    });
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    this.openBankMenuId = null;
    this.showBankDropdown = false;
  }

  toggleBankDropdown(event: Event): void {
    event.stopPropagation();
    this.showBankDropdown = !this.showBankDropdown;
  }

  selectBankOption(bank: string, event: Event): void {
    event.stopPropagation();
    this.bankForm.bankName = bank;
    this.showBankDropdown = false;
  }

  toggleBankMenu(id: number, event: Event): void {
    event.stopPropagation();
    this.openBankMenuId = this.openBankMenuId === id ? null : id;
  }

  setPrimaryBank(id: number): void {
    this.openBankMenuId = null;
    this.driverService.setPrimaryBankAccount(id).subscribe({
      next: (res) => {
        if (res.success) {
          this.bankAccounts = this.bankAccounts.map(acc => ({
            ...acc,
            isPrimary: acc.id === id
          }));
          this.loadBankAccounts();
        }
      }
    });
  }

  removeBank(id: number): void {
    this.openBankMenuId = null;
    if (confirm('Are you sure you want to remove this bank account?')) {
      this.driverService.deleteBankAccount(id).subscribe({
        next: (res) => {
          if (res.success) {
            this.loadBankAccounts();
          }
        }
      });
    }
  }

  onSaveBankDetails(): void {
    this.bankFormError = '';
    if (!this.bankForm.accountHolderName || (!this.bankForm.accountNumberMasked && !this.bankForm.upiId)) {
      this.bankFormError = 'Please enter account holder name and account number or UPI ID.';
      return;
    }
    this.isSubmittingBank = true;
    const payload = {
      ...this.bankForm,
      status: 'PENDING_APPROVAL'
    };
    this.driverService.saveBankAccount(payload).subscribe({
      next: (res) => {
        this.isSubmittingBank = false;
        if (res.success) {
          this.bankForm = {
            bankName: 'HDFC Bank',
            accountHolderName: '',
            accountNumberMasked: '',
            ifscCode: '',
            upiId: '',
            isPrimary: false
          };
          this.loadBankAccounts();
          this.navigateTo('BANK_DETAILS');
        } else {
          this.bankFormError = res.message || 'Failed to add bank details.';
        }
      },
      error: (err) => {
        this.isSubmittingBank = false;
        this.bankFormError = err?.error?.message || 'Failed to add bank details.';
      }
    });
  }

  emailError: string = '';
  profileFormError: string = '';

  validateEmail(): boolean {
    const email = (this.editForm.email || '').trim();
    if (!email) {
      this.emailError = 'Email address is required.';
      return false;
    }
    if (!validEmail(email)) {
      this.emailError = 'Please enter a valid email address (e.g., name@example.com).';
      return false;
    }
    this.emailError = '';
    return true;
  }

  onSaveProfile(): void {
    this.editForm.email = (this.editForm.email || '').trim();
    this.profileFormError = '';
    if (!this.validateEmail()) {
      return;
    }
    if (!this.editForm.dob) {
      this.profileFormError = 'Please select your Date of Birth.';
      return;
    }
    if (!this.editForm.gender) {
      this.profileFormError = 'Please select your Gender.';
      return;
    }

    const payload = {
      ...this.editForm,
      fullName: this.driverProfile?.fullName || this.editForm.fullName,
      phone: this.driverProfile?.phone || this.editForm.phone
    };

    this.driverService.updateProfile(payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.driverProfile = res.data;
          this.navigateTo('PERSONAL_INFO');
        }
      },
      error: (err) => {
        this.profileFormError = err?.error?.message || 'Failed to update profile.';
      }
    });
  }

  birthDay = 0;
  birthMonth = 0;
  birthYear = 0;
  readonly birthMonths = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  readonly birthYears = Array.from({length: new Date().getFullYear() - 1899}, (_,i) => new Date().getFullYear() - i);

  get birthDays() {
    const count = this.birthMonth ? new Date(this.birthYear || 2000, this.birthMonth, 0).getDate() : 31;
    return Array.from({length:count}, (_,i) => i+1);
  }

  checkDay() {
    if (this.birthDay > this.birthDays.length) this.birthDay = 0;
  }

  get birthInFuture() {
    return new Date(this.birthYear, this.birthMonth - 1, this.birthDay) > new Date();
  }

  openBirthDate(dialog: HTMLDialogElement) {
    const [year,month,day] = this.editForm.dob.slice(0,10).split('-').map(Number);
    this.birthYear = year || 0;
    this.birthMonth = month || 0;
    this.birthDay = day || 0;
    this.birthMenu = '';
    dialog.showModal();
  }

  birthMenu = '';

  toggleBirthMenu(field: string, dialog: HTMLDialogElement) {
    this.birthMenu = this.birthMenu === field ? '' : field;
    this.fleetView.detectChanges();
    const column = dialog.querySelector<HTMLElement>('.birth-options:not([hidden])');
    if (!column) return;
    const chosen = column.querySelector<HTMLElement>('[aria-pressed="true"]') || column.querySelector('button');
    if (chosen) {
      chosen.focus({preventScroll:true});
      column.scrollTop = chosen.offsetTop - (column.clientHeight - chosen.offsetHeight) / 2;
    }
  }

  closeBirthMenu(dialog: HTMLDialogElement) {
    dialog.querySelector<HTMLElement>('.birth-select[aria-expanded="true"]')?.focus({preventScroll:true});
    this.birthMenu = '';
  }

  cancelBirthMenu(event: Event, dialog: HTMLDialogElement) {
    if (this.birthMenu) {
      event.preventDefault();
      this.closeBirthMenu(dialog);
    }
  }

  confirmBirthDate(dialog: HTMLDialogElement) {
    this.editForm.dob = [this.birthYear,this.birthMonth,this.birthDay].map(n => String(n).padStart(2,'0')).join('-');
    this.profileFormError = '';
    dialog.close();
  }

  onToggleNotifications(): void {
    this.notificationsEnabled = !this.notificationsEnabled;
    this.driverService.updatePreferences({ pushEnabled: this.notificationsEnabled }).subscribe();
  }

  isDarkMode(): boolean {
    return this.themeService.isDarkMode();
  }

  onToggleDarkMode(): void {
    const current = this.isDarkMode();
    this.themeService.setThemeMode(current ? 'LIGHT' : 'DARK');
    this.driverService.updatePreferences({ themeMode: current ? 'LIGHT' : 'DARK' }).subscribe();
  }

  onApplyLanguage(): void {
    const langObj = this.languages.find(l => l.name === this.selectedLanguage || l.code === this.selectedLanguage);
    const langCode = langObj ? (langObj.code as SupportedLanguage) : SupportedLanguage.EN;
    this.languageManager.setLanguage(langCode).then(() => {
      this.globalAutoTranslate.forceReTranslate();
      this.driverService.updateProfile({ preferredLanguage: this.selectedLanguage }).subscribe({
        next: () => {
          if (this.driverProfile) {
            this.driverProfile.preferredLanguage = this.selectedLanguage;
          }
          this.navigateTo('MAIN');
        }
      });
    });
  }

  openDocumentDetail(doc: DocumentItem): void {
    this.selectedDocItem = doc;
    if (doc.status === 'NOT_UPLOADED') {
      this.openUploadForm();
    } else {
      this.navigateTo('DOCUMENT_DETAIL');
    }
  }

  openUploadForm(): void {
    if (this.selectedDocItem) {
      this.uploadDocNumber = this.selectedDocItem.docNumber || '';
    } else {
      this.uploadDocNumber = '';
    }
    this.uploadedFrontFile = null;
    this.uploadedBackFile = null;
    this.frontPreviewUrl = '';
    this.backPreviewUrl = '';
    this.navigateTo('UPLOAD_DOCUMENT');
  }

  onFileSelected(event: any, side: 'front' | 'back'): void {
    const file = event.target.files?.[0];
    if (!file) return;

    this.removeFile(side);
    if (side === 'front') {
      this.uploadedFrontFile = file;
      this.frontPreviewUrl = URL.createObjectURL(file);
    } else {
      this.uploadedBackFile = file;
      this.backPreviewUrl = URL.createObjectURL(file);
    }
  }

  removeFile(side: 'front' | 'back'): void {
    const preview = side === 'front' ? this.frontPreviewUrl : this.backPreviewUrl;
    if (preview) URL.revokeObjectURL(preview);
    if (side === 'front') {
      this.uploadedFrontFile = null;
      this.frontPreviewUrl = '';
    } else {
      this.uploadedBackFile = null;
      this.backPreviewUrl = '';
    }
  }

  onSubmitDocument(): void {
    if (!this.selectedDocItem) return;
    const driverId = this.driverProfile?.id;
    const doc = this.selectedDocItem;
    const files = [this.uploadedFrontFile,this.uploadedBackFile].filter((file):file is File=>!!file);
    if (!driverId || !files.length) { alert('Please load your profile and select a document.'); return; }
    forkJoin(files.map(file=>this.documentService.uploadDocument(file, doc.docTypeKey, 'DRIVER',driverId))).subscribe({
      next: responses => {
        if (responses.some(res=>!res?.data?.id)) { alert('Upload failed. Please retry.'); return; }
        const saved = responses[0].data;
        doc.status = 'UNDER_REVIEW';
        doc.submittedOn = new Date().toLocaleDateString();
        doc.fileName = saved.fileName;
        doc.fileUrl = this.documentService.downloadUrl(saved.id);
        doc.docNumber = this.uploadDocNumber || doc.docNumber || 'DOC-' + saved.id;
        this.removeFile('front');
        this.removeFile('back');
        this.navigateTo('DOCUMENT_DETAIL');
      },
      error:()=>alert('Upload failed. Please retry.')
    });
  }

  onViewUploadedFile(doc: DocumentItem): void {
    this.viewingFileUrl = doc.fileUrl || '';
    this.showFileViewerModal = true;
  }

  downloadViewingFile(): void {
    if (this.viewingFileUrl) {
      window.open(this.viewingFileUrl, '_blank');
    }
  }

  onPhotoCaptured(file: File): void {
    if (this.activeVehicleUploadSlot) {
      this.onVehicleDocCaptured(file);
      return;
    }

    const driverId = this.driverProfile?.id;
    if (!driverId) return;
    this.documentService.uploadDocument(file, 'PHOTO', 'DRIVER', driverId).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          const downloadUrl = this.documentService.downloadUrl(res.data.id);
          this.editForm.profilePhotoUrl = downloadUrl;
          this.onSaveProfile();
        }
      }
    });
    this.showPhotoModal = false;
  }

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
      next: () => this.router.navigate(['/splash']),
      error: () => this.router.navigate(['/splash'])
    });
  }
}
