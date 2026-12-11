# Corrección de correos FAC/TKT — seguimiento público

Se valida duplicidad con `trim().toLowerCase()` durante la captura y en `payloads()` del BFF. Angular muestra el mensaje solicitado bajo el correo y bloquea el envío hasta que ambas cuentas estén completas, el formulario sea válido y ambos correos estén confirmados como disponibles para el nodo y los valores actuales. La regla nueva se activa únicamente para FAC/TKT públicos; se mantienen las validaciones de confirmación y disponibilidad.

El BFF devuelve HTTP 400 / `SEGUIMIENTO_DUPLICATE_ACCESS_EMAIL` ante duplicados. Antes de crear usuarios verifica todos los correos pendientes, omitiendo perfiles ya confirmados en sesión. Conserva la revalidación individual de correo y de identidad, sesión, SMS y alcance antes de cada escritura, además de los bloqueos existentes. `seguimiento-email.service.js` fue revisado y no requiere cambios.

## Archivos modificados

Angular (rutas relativas al repositorio Angular):

- `src/app/pages/preRegistro/components/accesos/step-accesos.component.ts`
- `src/app/pages/preRegistro/components/accesos/step-accesos.component.html`
- `src/app/pages/preRegistro/components/accesos/step-accesos.component.css`
- `src/app/pages/registroProspectoCliente/registroProspectoCliente.component.ts`
- `src/app/pages/registroProspectoCliente/registroProspectoCliente.component.html`
- `src/app/pages/registroProspectoCliente/registroProspectoCliente.accesos-publicos.spec.ts` (nuevo)
- `tsconfig.seguimiento.spec.json`
- `docs/preregistro/incidencia-accesos-seguimiento-publico.md` (este informe)

BFF (`/Users/luistapia/Desktop/BFF/antares-bff`):

- `src/services/seguimiento-access.service.js`
- `src/routes/seguimiento-prospecto.routes.js`
- `test/seguimiento-liquidacion-nodos.test.js`

## Pruebas y resultados

Angular, Chromium headless instalado localmente:

```sh
CHROME_BIN='/Users/luistapia/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell' NG_BUILD_MAX_WORKERS=2 npx ng test --watch=false --browsers=ChromeHeadless --ts-config=tsconfig.seguimiento.spec.json --include='**/registroProspectoCliente.accesos-publicos.spec.ts' --include='**/registroProspectoCliente.nodos.spec.ts' --include='**/registroProspectoCliente.rutas.spec.ts'
```

Resultado: 21 correctas / 22. Las 12 nuevas pasan. Cubren ambas vacías; FAC o TKT incompleto; duplicados exactos y con mayúsculas/espacios; corrección inmediata del duplicado; disponibilidad pendiente, verificando, registrada o fallida; confirmación incorrecta; teléfono inválido; disponibilidad correspondiente a otro correo; envío válido; administración y una sola cuenta.

El fallo existente `entidad → sucursal → caja → entidad vuelve a consultar, sin mezclar documentos` espera seleccionar una caja, pero permanece en sucursal. Se reprodujo con los archivos originales de HEAD en `/tmp/seguimiento-angular-baseline`: 9 correctas / 10. No se modificó navegación para resolverlo.

La ejecución inicial con `tsconfig.spec.json` no compila por referencias existentes a `envioPreRegistroRealizado` en pruebas de prerregistro y por falta de `idSirio` en `leyenda-cajas.spec.ts`. La configuración específica de seguimiento compila correctamente. Chrome convencional no está instalado en la ruta predeterminada; se utilizó el ejecutable headless disponible.

BFF:

```sh
node --test test/seguimiento-liquidacion-nodos.test.js test/seguimiento-email.test.js test/seguimiento-progress.test.js
```

Resultado: 88 correctas / 92. Los siete casos nuevos pasan: duplicado exacto y normalizado con HTTP 400 y cero altas; segundo correo registrado o error de proveedor sin altas; orden de prevalidación de ambos y revalidación individual; omisión de perfiles confirmados; correo ocupado después de prevalidar.

Los cuatro fallos se reprodujeron sin los cambios en `/tmp/seguimiento-bff-baseline` (81 correctas / 85):

- Fallo de última cuenta: espera dos escrituras y observa tres.
- Fallo automático `reject`: espera 409 y obtiene 200.
- Fallo automático `unconfirmed`: espera 409 y obtiene 200.
- Actualización global incierta: espera 409 y obtiene 502.

Son casos de liquidación existentes; no se alteraron sus expectativas ni la implementación. Las pruebas de acceso de una cuenta existentes pasan. `git diff --check` pasó en ambos repositorios.

Los proveedores CORE se simularon mediante `fetchImpl`; no hubo escrituras reales en CORE ni borrados de registros CORE/Redis. No se agregaron APIs ni se modificaron liquidación, transiciones de estatus o navegación. No se hizo commit, push ni despliegue. La evidencia no permite afirmar que toda la suite esté verde: persisten los fallos anteriores descritos.

## Análisis separado: recuperación de registros parciales (NO implementada)

Angular considera completos los accesos cuando `cuentaComercio.hasPlatformAccess` es `true`; la misma suposición aparece en la evaluación de otros nodos y en la búsqueda de pendientes. En BFF, `accountProgress()` usa ese booleano como `platformComplete`; la ruta de accesos retorna éxito anticipadamente si ya es `true`, y la verificación de correo también lo consulta. Por tanto, una sola FAC puede ocultar la falta de TKT. La memoria `accessProfiles` de sesión no demuestra qué existe en CORE después de perder o renovar la sesión.

Propuesta para una intervención posterior:

1. Derivar los perfiles requeridos de la cuenta autorizada y de `expectedProfiles()`: FAC 7 y TKT 5 cuando corresponda, respetando administrador 1, controlador 9 y supervisor 8 en sus paquetes.
2. Consultar en CORE los usuarios realmente asociados al nodo, verificando identidad del comercio, `idSirio`, nivel de afiliación y perfil. No basta buscar el correo globalmente ni aceptar perfiles declarados por el cliente. En los servicios revisados no se encontró una lectura de usuarios por nodo; primero debe confirmarse el contrato de una lectura existente autorizada. No se propone agregar una API pública.
3. Calcular `faltantes = requeridos − perfiles confirmados en CORE`. Si existe FAC y falta TKT, preservar FAC y capturar/crear únicamente TKT. Si falta información, hay duplicados de perfil o asociaciones ambiguas, detener la recuperación para conciliación; no asumir acceso completo ni recrear usuarios.
4. Reconciliar el progreso y los permisos de accesos con esa evidencia en todas las lecturas que hoy dependen del booleano. No cambiar por ello las reglas de liquidación, los estatus ni la navegación. No restablecer indiscriminadamente `hasPlatformAccess` ni borrar claves Redis para forzar reintentos.
5. Bajo los bloqueos de sesión/enlace existentes, reconsultar perfiles y disponibilidad antes de crear cada faltante. Si una escritura tiene resultado incierto, consultar CORE antes de cualquier reintento. Marcar completo únicamente al confirmar todos los perfiles requeridos en CORE, sin duplicar los ya existentes.
6. Verificar escenarios FAC sola, TKT sola, ambas existentes, sesión nueva, dos solicitudes concurrentes y respuesta de creación perdida, comprobando que los perfiles existentes nunca se crean otra vez.

Esta corrección preventiva no recupera los nodos ya parciales. Tampoco convierte las altas en una transacción atómica: una carrera externa o fallo posterior a la primera alta todavía puede producir un resultado parcial. La revalidación individual se conserva precisamente para detectar cambios de disponibilidad antes de cada escritura.
