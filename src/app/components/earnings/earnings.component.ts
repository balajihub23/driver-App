import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BottomNavigationComponent } from '../../shared/components/bottom-navigation/bottom-navigation.component';
import { DriverService } from '../../core/services/driver.service';

@Component({
  selector: 'app-earnings',
  standalone: true,
  imports: [CommonModule, FormsModule, BottomNavigationComponent],
  templateUrl: './earnings.component.html',
  styleUrl: './earnings.component.scss'
})
export class EarningsComponent implements OnInit {
  driverService = inject(DriverService);

  selectedChartPeriod: 'Weekly' | 'Monthly' = 'Weekly';
  showChartPeriodMenu: boolean = false;

  toggleChartPeriodMenu(event: Event): void {
    event.stopPropagation();
    this.showChartPeriodMenu = !this.showChartPeriodMenu;
  }

  selectChartPeriod(period: 'Weekly' | 'Monthly', event: Event): void {
    event.stopPropagation();
    this.selectedChartPeriod = period;
    this.showChartPeriodMenu = false;
  }

  activeTab: 'withdrawable' | 'total' = 'withdrawable';
  currentView: 'main' | 'confirm-withdraw' | 'withdraw-success' = 'main';
  showAllHistory: boolean = false;
  lastWithdrawalRefId: string = '';
  lastWithdrawnAmount: number = 0;

  earningsData: any = null;
  bankAccount: any = null;
  bankAccounts: any[] = [];
  withdrawals: any[] = [];

  get currentDayIndex(): number {
    const day = new Date().getDay(); // 0: Sun, 1: Mon ... 6: Sat
    return day === 0 ? 6 : day - 1; // Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6
  }

  weeklyBars = [
    { day: 'M', height: '60%', index: 0 },
    { day: 'T', height: '85%', index: 1 },
    { day: 'W', height: '40%', index: 2 },
    { day: 'T', height: '95%', index: 3 },
    { day: 'F', height: '80%', index: 4 },
    { day: 'S', height: '70%', index: 5 },
    { day: 'S', height: '30%', index: 6 }
  ];

  showBankModal: boolean = false;
  showWithdrawModal: boolean = false;
  withdrawAmount: number | null = null;
  selectedBankAccountId: number | null = null;

  withdrawErrorText: string = '';
  withdrawSuccessText: string = '';
  isSubmittingWithdrawal: boolean = false;
  isSubmittingBank: boolean = false;

  bankForm = {
    bankName: 'HDFC Bank',
    accountHolderName: '',
    accountNumberMasked: '',
    ifscCode: '',
    upiId: '',
    isPrimary: false
  };

  bankNameOptions = [
    'HDFC Bank',
    'ICICI Bank',
    'State Bank of India',
    'Axis Bank',
    'Kotak Mahindra Bank',
    'Punjab National Bank',
    'Bank of Baroda',
    'Canara Bank',
    'UPI Account',
    'Other Bank'
  ];

  ngOnInit(): void {
    this.loadEarnings();
    this.loadBankAccounts();
  }

  loadEarnings(): void {
    this.driverService.getEarningsSummary().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.earningsData = res.data;
          this.withdrawals = res.data.withdrawals || [];
          if (res.data.bankAccounts && res.data.bankAccounts.length > 0) {
            this.bankAccounts = res.data.bankAccounts;
            this.updatePrimaryBankAccount();
          }
          if (this.showWithdrawModal) {
            this.validateWithdrawAmount();
          }
        }
      }
    });
  }

  loadBankAccounts(): void {
    this.driverService.getBankAccounts().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.bankAccounts = res.data;
          this.updatePrimaryBankAccount();
        }
      }
    });
  }

  private updatePrimaryBankAccount(): void {
    if (this.bankAccounts.length > 0) {
      const primary = this.bankAccounts.find(a => a.isPrimary) || this.bankAccounts[0];
      this.bankAccount = primary;
      if (!this.selectedBankAccountId && primary) {
        this.selectedBankAccountId = primary.id;
      }
    } else {
      this.bankAccount = null;
      this.selectedBankAccountId = null;
    }
  }

  hasBankAccount(): boolean {
    return this.bankAccounts.length > 0;
  }

  getWithdrawableBalance(): number {
    return this.earningsData?.withdrawableAmount || 0;
  }

  openWithdrawModal(): void {
    this.showWithdrawModal = true;
    this.withdrawAmount = null;
    this.withdrawSuccessText = '';
    if (this.bankAccounts.length > 0 && !this.selectedBankAccountId) {
      const primary = this.bankAccounts.find(a => a.isPrimary) || this.bankAccounts[0];
      this.selectedBankAccountId = primary ? primary.id : null;
    }
    this.validateWithdrawAmount();
  }

  openBankModalFromWithdraw(): void {
    this.showWithdrawModal = false;
    this.resetBankForm();
    this.showBankModal = true;
  }

  resetBankForm(): void {
    this.bankForm = {
      bankName: 'HDFC Bank',
      accountHolderName: '',
      accountNumberMasked: '',
      ifscCode: '',
      upiId: '',
      isPrimary: this.bankAccounts.length === 0
    };
  }

  validateWithdrawAmount(): boolean {
    this.withdrawSuccessText = '';

    if (!this.hasBankAccount()) {
      this.withdrawErrorText = '⚠️ Bank details required: Please link a bank account or UPI ID first before requesting a withdrawal.';
      return false;
    }

    if (!this.selectedBankAccountId) {
      this.withdrawErrorText = '⚠️ Please select a bank account to receive the withdrawal.';
      return false;
    }

    if (this.getWithdrawableBalance() <= 0) {
      this.withdrawErrorText = '⚠️ You currently have ₹0 withdrawable balance available.';
      return false;
    }

    if (this.withdrawAmount === null || this.withdrawAmount === undefined || isNaN(this.withdrawAmount)) {
      this.withdrawErrorText = '⚠️ Please enter a withdrawal amount.';
      return false;
    }

    if (this.withdrawAmount <= 0) {
      this.withdrawErrorText = '⚠️ Please enter an amount greater than ₹0.';
      return false;
    }

    if (this.withdrawAmount > this.getWithdrawableBalance()) {
      this.withdrawErrorText = `⚠️ Amount (₹${this.withdrawAmount}) cannot exceed your available withdrawable balance (₹${this.getWithdrawableBalance()}).`;
      return false;
    }

    this.withdrawErrorText = '';
    return true;
  }

  onSaveBank(): void {
    if (!this.bankForm.accountHolderName || (!this.bankForm.accountNumberMasked && !this.bankForm.upiId)) {
      alert('Please fill in account holder name and either bank account number or UPI ID.');
      return;
    }

    this.isSubmittingBank = true;
    this.driverService.saveBankAccount(this.bankForm).subscribe({
      next: (res) => {
        this.isSubmittingBank = false;
        if (res.success && res.data) {
          this.showBankModal = false;
          this.loadBankAccounts();
          this.loadEarnings();
          this.resetBankForm();
        }
      },
      error: () => {
        this.isSubmittingBank = false;
      }
    });
  }

  onDeleteBankAccount(id: number): void {
    if (confirm('Are you sure you want to remove this bank account?')) {
      this.driverService.deleteBankAccount(id).subscribe({
        next: (res) => {
          if (res.success) {
            this.loadBankAccounts();
            this.loadEarnings();
          }
        }
      });
    }
  }

  onSetPrimaryBankAccount(id: number): void {
    this.driverService.setPrimaryBankAccount(id).subscribe({
      next: (res) => {
        if (res.success) {
          this.loadBankAccounts();
        }
      }
    });
  }

  getApprovedBankAccounts(): any[] {
    return (this.bankAccounts || []).filter(b => !b.status || b.status === 'APPROVED' || b.status === 'Approved');
  }

  getPrimaryApprovedBank(): any {
    const approved = this.getApprovedBankAccounts();
    return approved.find(b => b.isPrimary) || approved[0] || null;
  }

  openConfirmWithdraw(): void {
    const balance = this.getWithdrawableBalance();
    const primary = this.getPrimaryApprovedBank();
    if (!primary) {
      this.withdrawErrorText = 'No approved bank account found. Please add and get a bank account approved under Profile → Bank Details.';
      return;
    }
    this.withdrawAmount = balance;
    this.selectedBankAccountId = primary.id;
    this.withdrawErrorText = '';
    this.currentView = 'confirm-withdraw';
  }

  backToEarningsMain(): void {
    this.currentView = 'main';
    this.withdrawErrorText = '';
  }

  copyRefId(): void {
    if (this.lastWithdrawalRefId && navigator.clipboard) {
      navigator.clipboard.writeText(this.lastWithdrawalRefId).catch(() => {});
    }
  }

  onRequestWithdrawal(): void {
    if (!this.validateWithdrawAmount() || !this.withdrawAmount || this.isSubmittingWithdrawal) return;

    this.isSubmittingWithdrawal = true;
    this.withdrawErrorText = '';
    this.withdrawSuccessText = '';
    const requestedAmt = this.withdrawAmount;

    this.driverService.requestWithdrawal(requestedAmt, this.selectedBankAccountId).subscribe({
      next: (res) => {
        this.isSubmittingWithdrawal = false;
        if (res && res.success) {
          this.lastWithdrawnAmount = requestedAmt;
          this.lastWithdrawalRefId = res.data?.referenceId || `#RNT-WDR-${Math.floor(10000 + Math.random() * 90000)}`;
          this.withdrawAmount = null;
          this.loadEarnings();
          this.currentView = 'withdraw-success';
        } else {
          this.withdrawErrorText = res.message || 'Failed to submit withdrawal request.';
        }
      },
      error: (err) => {
        this.isSubmittingWithdrawal = false;
        this.withdrawErrorText = err.error?.message || 'Failed to submit withdrawal request. Please try again.';
      }
    });
  }
}
