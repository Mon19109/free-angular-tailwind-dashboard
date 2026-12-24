import { AuthService } from '../../../services/auth.service';
import { canAddCommerceLevel, canSendCommerceInvitation, getSessionRole } from '../../services/session-role';
import { CommonModule } from '@angular/common';
import { Component, ElementRef, QueryList, ViewChildren, ChangeDetectorRef, inject } from '@angular/core';
import { SidebarService } from '../../services/sidebar.service';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { SafeHtmlPipe } from '../../pipe/safe-html.pipe';
import { SidebarWidgetComponent } from './app-sidebar-widget.component';
import { combineLatest, Subscription } from 'rxjs';

type NavItem = {
  name: string;
  icon: string;
  path?: string;
  new?: boolean;
  access?: MenuAccess;
  subItems?: { name: string; path: string; pro?: boolean; new?: boolean }[];
};

type MenuAccess =
  | 'reportesAdquirencia'
  | 'reportesEmision'
  | 'saldos'
  | 'centroReportes'
  | 'usuarios'
  | 'gestionNegocio'
  | 'consultaComercios'
  | 'dashboardPreregistroClientes'
  | 'agregarNivelComercio'
  | 'enviarInvitacionComercio'
  | 'pagosDigitales'
  | 'gestionPagos';

type MenuSection = {
  title: string;
  access?: MenuAccess;
  items: NavItem[];
};

@Component({
  selector: 'app-sidebar',
  imports: [
    CommonModule,
    RouterModule,
    SafeHtmlPipe,
    SidebarWidgetComponent
  ],
  templateUrl: './app-sidebar.component.html',
})
export class AppSidebarComponent {
  private readonly auth = inject(AuthService);

  private get idBusinessModel() { return this.getSessionNumber('idBusinessModel'); }
  private get idPerfil() { return this.getSessionNumber('idPerfil'); }
  private get idProfile(): number {
  return Number(this.auth.getSessionValue('idProfile')) || 0;
}
  private get idRol() { return getSessionRole(this.auth); }

  private readonly allPanelPrincipalItems: NavItem[] = [
    {
      name: 'PANEL PRINCIPAL',
      icon: '<i class="fas fa-home fa-lg"></i>',
      path: '/dashboard'
    }
  ];

  get panelPrincipalItems(): NavItem[] {
    return [11, 12].includes(this.idPerfil) ? [] : this.allPanelPrincipalItems;
  }

  private readonly allMenuSections: MenuSection[] = [
    {
      title: 'REPORTES',
      items: [
        {
          name: 'REPORTES ADQUIRENCIA',
          icon: '<i class="fas fa-chart-line fa-lg"></i>',
          access: 'reportesAdquirencia',
  
          subItems: [
            {
              name: 'Transacciones',
              path: '/transacciones_adquirencia'
            },
            {
              name: 'Operaciones',
              path: '/operaciones_adquirencia'
            }
          ]
        },
        {
          name: 'REPORTES EMISIÓN',
           icon: '<i class="fas fa-chart-pie fa-lg"></i>',
          access: 'reportesEmision',
          subItems: [
            {
              name: 'Transacciones',
              path: '/transacciones_emision'
            },
            {
              name: 'Operaciones',
              path: '/operaciones_emision'
            },
            {
              name: 'Tarjeta',
              path: '/tarjeta'
            }
          ]
        },
        {
          name: 'USUARIOS',
           icon: '<i class="fas fa-users fa-lg"></i>',
          access: 'usuarios',
    
         subItems: [
            {
              name: 'Lista de Usuarios',
               path: "/usuarios"
            }
          ]
         
        },
        {
          name: 'SALDOS',
            icon: '<i class="fas fa-dollar-sign fa-lg"></i>',
          path: '/saldos',
          access: 'saldos'
        },
        {
          name: 'CENTRO DE REPORTES',
          icon: '<i class="fas fa-sitemap fa-lg"></i>',
          path: '/reportes',
          access: 'centroReportes'
        }
      ]
    },

    {
      title: 'PAGOS DIGITALES',
      access: 'pagosDigitales',
      items: [
        {
          name: 'PAGO A DISTANCIA',
          icon: '<i class="fas fa-link fa-lg"></i>',
          path: '/pago_distancia'
        }
      ]
    },

    {
      title: 'GESTIÓN DE PAGOS',
      access: 'gestionPagos',
      items: [
        {
          name: 'ALTAS DE BENEFICIARIO',
          icon: '<i class="fas fa-user-plus fa-lg"></i>',
          path: '/beneficiarios'
        },
        {
          name: 'ENVÍOS',
           icon: '<i class="fas fa-exchange-alt fa-lg"></i>',
          path: '/orden_pago'
        }
      ]
    },

    {
      title: 'GESTIÓN DE NEGOCIO',
      access: 'gestionNegocio',
      items: [
       {
  name: 'CONSULTA DE COMERCIOS',
  icon: '<i class="fas fa-store fa-lg"></i>',
  path: '/consulta_comercios',
  access: 'consultaComercios'
},
{
  name: 'DASHBOARD PREREGISTRO CLIENTES',
  icon: '<i class="fas fa-chart-column fa-lg"></i>',
  path: '/dashboard_preregistro_clientes',
  access: 'dashboardPreregistroClientes'
},
{
  name: 'AGREGAR NIVEL A COMERCIO EXISTENTE',
          icon: '<i class="fas fa-plus-square fa-lg"></i>',
          path: '/agregar_nivel_comercio',
          access: 'agregarNivelComercio'
        }
      ]
    },

    {
      title: 'OTROS',
      items: [
        {
          name: 'INFORMACIÓN DE CUENTA',
          icon: '<i class="fas fa-circle-info fa-lg"></i>',
          path: '/informacion_cuenta'
        },
        {
          name: 'ENVIAR INVITACIÓN A COMERCIO',
          icon: '<i class="fas fa-paper-plane fa-lg"></i>',
          path: '/enviar_invitacion_comercio',
          access: 'enviarInvitacionComercio'
        },
        {
          name: 'MANUALES',
           icon: '<i class="fas fa-book fa-lg"></i>',
          path: '/manuales'
        }
      ]
    }
  ];

  menuSections: MenuSection[] = [];


  openSubmenu: string | null | number = null;
  subMenuHeights: { [key: string]: number } = {};
  @ViewChildren('subMenu') subMenuRefs!: QueryList<ElementRef>;

  readonly isExpanded$;
  readonly isMobileOpen$;
  readonly isHovered$;

  private subscription: Subscription = new Subscription();

  constructor(
    public sidebarService: SidebarService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.isExpanded$ = this.sidebarService.isExpanded$;
    this.isMobileOpen$ = this.sidebarService.isMobileOpen$;
    this.isHovered$ = this.sidebarService.isHovered$;
  }

  ngOnInit() {
    this.subscription.add(this.auth.authStatus$.subscribe(() => {
      this.actualizarMenu();
      this.setActiveMenuFromRoute(this.router.url);
    }));

    // Subscribe to router events
    this.subscription.add(
      this.router.events.subscribe(event => {
        if (event instanceof NavigationEnd) {
          this.setActiveMenuFromRoute(this.router.url);
        }
      })
    );

    // Subscribe to combined observables to close submenus when all are false
    this.subscription.add(
      combineLatest([this.isExpanded$, this.isMobileOpen$, this.isHovered$]).subscribe(
        ([isExpanded, isMobileOpen, isHovered]) => {
          if (!isExpanded && !isMobileOpen && !isHovered) {
            // this.openSubmenu = null;
            // this.savedSubMenuHeights = { ...this.subMenuHeights };
            // this.subMenuHeights = {};
            this.cdr.detectChanges();
          } else {
            // Restore saved heights when reopening
            // this.subMenuHeights = { ...this.savedSubMenuHeights };
            // this.cdr.detectChanges();
          }
        }
      )
    );

    // Initial load
    this.setActiveMenuFromRoute(this.router.url);
  }

  ngOnDestroy() {
    // Clean up subscriptions
    this.subscription.unsubscribe();
  }

  isActive(path: string): boolean {
    return this.router.url === path;
  }

  toggleSubmenu(section: string, index: number) {
    const key = `${section}-${index}`;

    if (this.openSubmenu === key) {
      this.openSubmenu = null;
      this.subMenuHeights[key] = 0;
    } else {
      this.openSubmenu = key;

      setTimeout(() => {
        const el = document.getElementById(key);
        if (el) {
          this.subMenuHeights[key] = el.scrollHeight;
          this.cdr.detectChanges(); // Ensure UI updates
        }
      });
    }
  }

  onSidebarMouseEnter() {
    this.isExpanded$.subscribe(expanded => {
      if (!expanded) {
        this.sidebarService.setHovered(true);
      }
    }).unsubscribe();
  }

  private setActiveMenuFromRoute(currentUrl: string) {

  this.menuSections.forEach((section: any) => {

    section.items.forEach((nav: any, i: number) => {

      if (nav.subItems) {

        nav.subItems.forEach((subItem: any) => {

          if (currentUrl === subItem.path) {

            const key = `${section.title}-${i}`;

            this.openSubmenu = key;

            setTimeout(() => {

              const el = document.getElementById(key);

              if (el) {
                this.subMenuHeights[key] = el.scrollHeight;
                this.cdr.detectChanges();
              }

            });

          }

        });
 
      }

    });

  });

}

  onSubmenuClick() {
    /* console.log('click submenu'); */
    this.isMobileOpen$.subscribe(isMobile => {
      if (isMobile) {
        this.sidebarService.setMobileOpen(false);
      }
    }).unsubscribe();
  }  

  private actualizarMenu(): void {
    if (this.idPerfil === 12) {
  this.menuSections = this.allMenuSections.map(section => ({
    ...section,
    items: section.items.filter(item =>
      this.auth.hasValidSession() && (
        item.access === 'dashboardPreregistroClientes' ||
        item.access === 'consultaComercios'
      )
    )
  })).filter(section => section.items.length > 0);
  return;
}
    if (this.idPerfil === 11) {
  this.menuSections = this.allMenuSections.map(section => ({
    ...section,
    items: section.items.filter(item =>
      this.auth.hasValidSession() && (
        item.access === 'enviarInvitacionComercio' ||
        item.access === 'dashboardPreregistroClientes' ||
        item.access === 'consultaComercios'
      )
    )
  })).filter(section => section.items.length > 0);
  return;
}

    this.menuSections = this.allMenuSections.map(section => ({
      ...section,
      items: section.items.filter(item => {
        // Consulta evalúa rol autenticado y la regla original de su sección.
        if (
  item.access === 'consultaComercios' ||
  item.access === 'dashboardPreregistroClientes'
) {
  return this.hasMenuAccess(item.access);
}
        return this.hasMenuAccess(section.access) && this.hasMenuAccess(item.access);
      })
    })).filter(section => section.items.length > 0);
  }

  private hasMenuAccess(access?: MenuAccess): boolean {
   /* if (access === 'dashboardPreregistroClientes') {
  return this.auth.hasValidSession() && this.idRol === 2;
}*/

if (access === 'dashboardPreregistroClientes') {
  return this.auth.hasValidSession()
    && (this.idRol === 2 || this.idPerfil === 11);
}

    if (access === 'consultaComercios') {
      const user = this.auth.getUserData();
      // Evaluar la sesión actual en cada emisión; nunca usar el modelo legacy para Consulta.
      const modelo = user.idBusinessModel;
      const modeloValido = (typeof modelo === 'number' || typeof modelo === 'string')
        && String(modelo).trim() !== '';
      const modeloPermitido = modeloValido && ([1, 2, 3].includes(Number(modelo))
        || (Number(modelo) === 0 && Number(user.idPerfil) === 9));
      //return this.auth.hasValidSession() && [2, 3, 4, 5, 6].includes(Number(user.idRol))
      //  && modeloPermitido;
      return this.auth.hasValidSession()
  && (
    Number(user.idPerfil) === 11 ||
    (
      [2, 3, 4, 5, 6].includes(Number(user.idRol))
      && modeloPermitido
    )
  );
    }
    if (!this.auth.hasValidSession()) return false;
    if (!access) return true;
    //if (access === 'enviarInvitacionComercio') return canSendCommerceInvitation(this.idRol);
    if (access === 'enviarInvitacionComercio') {
  return this.idPerfil === 11 || canSendCommerceInvitation(this.idRol);
}
    if (access === 'agregarNivelComercio') return canAddCommerceLevel(this.idRol);

    if (access === 'gestionPagos' && this.idRol === 6) {
      return false;
    }

    const accesoTotalModeloCero = this.idBusinessModel === 0 && this.idPerfil === 9;
    if (accesoTotalModeloCero) return true;

    switch (access) {
      case 'reportesAdquirencia':
      case 'pagosDigitales':
        return this.idBusinessModel === 2 || this.idBusinessModel === 3;
      case 'reportesEmision':
      case 'usuarios':
        return this.idBusinessModel === 1 || this.idBusinessModel === 3;
      case 'saldos':
      case 'centroReportes':
      case 'gestionNegocio':
        return [1, 2, 3].includes(this.idBusinessModel);
      case 'gestionPagos':
        return [1, 2, 3].includes(this.idBusinessModel) && this.idPerfil !== 4;
    }
  }

  private getSessionNumber(key: 'idBusinessModel' | 'idPerfil' | 'idRol'): number {
    return Number(this.auth.getSessionValue(key)) || 0;
  }

  
}
