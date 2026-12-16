import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../services/auth.service';
export const contratosGuard: CanActivateFn = () => {
  const auth = inject(AuthService), router = inject(Router);
  return auth.validarSesion().pipe(map(() => auth.hasValidSession() && Number(auth.getSessionValue('idPerfil')) === 13
    || router.createUrlTree(['/dashboard_preregistro_clientes'])));
};
