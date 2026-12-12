# Afiliación por rama autorizada

Entrega local: 11 de diciembre de 2026. Sin commit, push, despliegue ni escrituras en CORE real.

## Comportamiento implementado

- Requieren afiliación los subafiliados (nivel 3), entidades (4) y sucursales (5) en estatus 34. El tipo de liquidación no determina la aplicabilidad. Cajas (6), terminales (7) y nodos fuera de esta etapa permanecen visibles, deshabilitados para captura.
- La raíz operativa es la selección autorizada del dashboard. Se verifica su identidad y el árbol devuelto por CORE; no se recorren los `fatherId` hasta el padre general. Una entidad utiliza su GUID; una sucursal independiente utiliza su propio GUID; un subafiliado seleccionado utiliza el suyo. Angular no proporciona un GUID arbitrario para esta operación.
- Se consultan las afiliaciones de todos los participantes. Sin registros se utiliza POST; con AMEX y PROSA existentes, PUT conserva sus identificadores y exige cambios válidos. Un registro parcial o un resultado incierto impide una nueva escritura insegura. GET confirma los datos guardados.
- Los guardados intermedios conservan el estatus 34. Tras confirmar la última afiliación, el BFF vuelve a verificar el árbol completo y envía una única actualización con `{ commerceGuid: GUID_DE_LA_RAMA, idStatus: 19, updateStatusOnCascade: true }`, mediante el adaptador existente de `merchant/updateData`. Angular no actualiza el estatus.
- Los participantes y sus identidades se conservan en Redis para reconocerlos después de pasar de 34 a 19. Las lecturas posteriores comprueban sus afiliaciones, la estructura e identidad de la rama y el estatus de la raíz y los participantes. Un timeout no autoriza repetir escrituras.
- Si todas las afiliaciones ya estaban registradas, se permite finalizar sin repetir POST cuando el BFF confirma que es seguro. Si inicialmente no hay participantes, no se introduce una transición nueva.

## Seguridad de la cascada

El contrato disponible no confirma que CORE preserve hijos que hayan avanzado a otras etapas. Conforme a la aclaración del usuario, si cualquier nodo de la rama tiene un estatus distinto de 34 o 19, se conservan y permiten guardar las afiliaciones, pero se bloquea únicamente la actualización global y se muestra el motivo. Los nodos que ya están en 19 no retroceden al recibir 19.

El bloqueo de una rama no impide finalizar una sucursal independiente seleccionada con su propia referencia y GUID. Cajas y terminales se incluyen en la comprobación de seguridad de la rama y se dejan a cargo de la cascada de CORE; no reciben afiliaciones manuales.

La preservación real de otras etapas por CORE sigue pendiente de confirmación. Las pruebas verifican el alcance de las solicitudes y respuestas simuladas; no demuestran el comportamiento interno del proveedor en producción.

## Cambios conservados y corregidos

Se conservaron las validaciones de sesión, perfiles, referencias, identidad, GUID, pertenencia al árbol, concurrencia, confirmación mediante GET y los marcadores persistentes de operaciones inciertas. También se conserva el árbol completo de la rama y su expansión, contracción y minimización.

Se corrigió la resolución que ascendía al padre general. La aplicabilidad ya no depende de `dispersionAccount`; no se agregan lecturas de `account/get` para determinar liquidación. Se mantiene ese recurso como respaldo cuando es necesario verificar la identidad y obtener el GUID autorizado. Se distingue entre nodo no aplicable y afiliación registrada, y se conserva el conjunto de participantes al confirmar el cambio de estatus.

## Pantalla

| Estado | Acción |
| --- | --- |
| Captura con otros nodos pendientes | Guardar y continuar, dorado y flecha |
| Última captura pendiente | Guardar y finalizar, verde y confirmación |
| Afiliación existente | Indicador verde; Actualizar afiliación azul, habilitado solo con cambios válidos |
| Afiliación existente y otros pendientes | Siguiente con borde dorado, sin guardar de nuevo |
| Todas existentes y transición segura pendiente | Finalizar afiliación como acción principal |
| Salida | Volver, neutro, con protección de cambios sin guardar |

Las lecturas de recuperación son automáticas. Se eliminaron los botones permanentes de consulta de progreso y verificación. Durante las operaciones se bloquean acciones y se muestra procesamiento. El modal intermedio confirmado avanza al siguiente pendiente al aceptarlo; el éxito final confirmado regresa al dashboard. Una finalización incierta no muestra éxito global ni repite escrituras. Los estilos se limitan al componente y tienen comprobaciones automatizadas en tema claro y oscuro.

## Archivos modificados o agregados

Angular (`free-angular-tailwind-dashboard`):

- `src/app/pages/registroAfiliacion/registroAfiliacion.component.ts`
- `src/app/pages/registroAfiliacion/registroAfiliacion.component.html`
- `src/app/pages/registroAfiliacion/registroAfiliacion.component.css`
- `src/app/pages/registroAfiliacion/registroAfiliacion.component.spec.ts`
- `src/app/pages/registroAfiliacion/registroAfiliacion-session.spec.ts`
- `src/app/pages/registroAfiliacion/registroAfiliacion-mixta.spec.ts` (nuevo)
- `src/app/services/afiliaciones.service.ts`
- `src/app/services/afiliaciones.service.spec.ts` (nuevo)
- `tsconfig.afiliaciones.spec.json` (nuevo)
- `docs/preregistro/afiliacion-rama-autorizada.md` (este reporte)

BFF (`antares-bff`):

- `src/services/comercios-affiliation.service.js`
- `test/comercios-affiliation.test.js`
- `test/comercios-affiliation-progress.test.js`
- `test/comercios-affiliation-routes.test.js`
- `test/comercios-affiliation-tree.test.js`
- `test/comercios-affiliation-diagnostic.test.js`

## Verificación ejecutada

| Verificación | Resultado |
| --- | --- |
| BFF: `node --check src/services/comercios-affiliation.service.js` | Correcto |
| BFF: `node --test test/comercios-affiliation*.test.js` | 106 pruebas aprobadas, 0 fallidas |
| Angular: pruebas de componente, sesión, árbol mixto y servicio con Chromium Headless | 55 pruebas aprobadas, 0 fallidas |
| Angular: `npx tsc --noEmit -p tsconfig.afiliaciones.spec.json` | Correcto |
| Angular: `NG_BUILD_MAX_WORKERS=2 npx ng build --configuration production` | Correcto, salida en `dist/ng-tailadmin` |
| `git diff --check` en ambos repositorios | Sin errores |

El BFF es JavaScript y no dispone de un script de compilación en su `package.json`; se validó su sintaxis y se ejecutaron las pruebas. Las integraciones usan CORE simulado y Redis temporal aislado.

Se cubrieron selección de subafiliado, entidad y sucursal independiente; árboles con estatus mixtos; exclusión de cajas y terminales; independencia del tipo de liquidación; POST, PUT e IDs; reanudación; afiliaciones existentes; guardados intermedios; última afiliación; errores y timeouts; concurrencia; cambio global único; persistencia de participantes; bloqueo de cascada y otra rama independiente; protecciones de sesión, autorización e identidad; navegación y botones; recuperación por lecturas; confirmaciones y estilos claro/oscuro.

El build emitió advertencias de presupuesto inicial (5.07 MB frente al umbral de advertencia de 4 MB), dependencias CommonJS y diagnósticos de plantillas fuera de los archivos modificados. No hubo errores de compilación. No se realizó una revisión visual manual en navegador ni pruebas contra CORE real.

No se modificaron preregistro, seguimiento público, liquidación, documentación, accesos, Consulta de Comercios ni dashboards. No se agregaron APIs, eliminaron registros existentes ni realizaron cambios en Ubuntu. La validación funcional se limitó al módulo de afiliación; no se ejecutó una regresión integral de los demás módulos.
