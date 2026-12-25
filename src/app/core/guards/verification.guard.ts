import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { DriverService } from '../services/driver.service';
import { map, catchError, of } from 'rxjs';

export const verificationGuard: CanActivateFn = () => {
  const driverService = inject(DriverService);
  const router = inject(Router);

  const denied = router.createUrlTree(['/dashboard']);
  return driverService.accessProfile().pipe(
    map(res => (res?.data ?? res)?.workEligible === true ? true : denied),
    catchError(() => of(denied))
  );
};
