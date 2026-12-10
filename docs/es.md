# Philips Dynalite

Controle una instalación de iluminación **Philips Dynalite** desde Gladys, en
la red local, mediante una pasarela Ethernet Dynalite (PDEG, DDNG o cualquier
pasarela que retransmita el bus DyNet por TCP): los preajustes de cada zona,
cada canal regulable, los canales de relé y las persianas o cortinas
controladas por preajustes. Lo que ocurre en el bus (un pulsador de pared, un
temporizador, otro sistema) aparece al instante en Gladys.

> **Developed without the hardware: feedback welcome.** Desarrollada sin el
> hardware: sus comentarios son bienvenidos. La integración se escribió a partir
> del protocolo DyNet 1 y se probó con una pasarela simulada, no en una
> instalación real. Cuéntenos cómo se comporta en
> [GitHub](https://github.com/guim31/gladys-dynalite/issues).

Esta integración no está afiliada a Signify (Philips Dynalite).

## Requisitos

- Gladys Assistant 5.2.0 o posterior.
- Una pasarela Ethernet Dynalite en una red que Gladys pueda alcanzar, con su
  puerto TCP abierto (12345 por defecto, configurable en DLight o en la página
  web de la pasarela).
- Los números de zona de la instalación y, para cada zona, los canales y
  preajustes que desea controlar. El proyecto DLight de su instalador los
  contiene; el botón «Probar la conexión» también enumera las zonas que ve en
  el bus.

## Instalación

1. En Gladys, abra **Integraciones** y luego **Instalar desde GitHub**.
2. Introduzca `https://github.com/guim31/gladys-dynalite`.
3. Abra la configuración de la integración, indique la dirección de la
   pasarela y las zonas, y guarde.
4. Abra la pestaña **Descubrir** y añada los dispositivos que desee.

## Configuración

### Describir las zonas

El campo **Zonas** describe en una línea lo que Gladys controla: las zonas se
separan con `;` y las partes de una zona con `|`. Una zona empieza por su
número (1 a 255) y un nombre opcional, seguido de cualquiera de estas partes
(las palabras clave están en inglés, sea cual sea el idioma):

| Parte                         | Significado                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| `channels 1-3, 4=Lámpara`     | canales regulables: una luz cada uno, con nombre si usted lo indica                    |
| `switches 5, 6=Ventilador`    | canales de relé: solo encendido/apagado                                                |
| `presets 1=Día, 2, 4=Apagado` | los preajustes del selector de la zona (si no, 1=Encendido, 2, 3, 4=Apagado)           |
| `fade 1,5`                    | el fundido de la zona, en segundos (si no, el ajuste general)                          |
| `cover` o `cover 1, 2, 4`     | una persiana o cortina: los preajustes de abrir, cerrar y parar (1, 2 y 4 por defecto) |

Ejemplo:

```
1 Salón | channels 1-3, 4=Lámpara | presets 1=Día, 2=Noche, 4=Apagado | fade 2 ; 2 Cocina | switches 5 ; 5 Persiana despacho | cover
```

Un error nunca bloquea el resto: la parte errónea se ignora, se escribe en los
registros y se muestra con «Probar la conexión».

### Otros ajustes

- **Dirección de la pasarela** y **Puerto de la pasarela**: dónde escucha la
  pasarela.
- **Fundido predeterminado**: el fundido de los preajustes y niveles enviados
  por Gladys, salvo que una zona tenga el suyo. Un cambio de nivel lleva como
  máximo 5,1 segundos de fundido (el límite del mensaje DyNet).
- **Actualización de los niveles**: el bus informa por sí mismo de la mayoría de
  los cambios; Gladys también pide a cada zona su preajuste y sus niveles con
  este intervalo, para captar lo que el bus no dice.
- **Idioma de los nombres de los dispositivos**: los nombres dados a los nuevos
  dispositivos y funciones. Quedan fijados en Gladys una vez añadido el
  dispositivo.

## Dispositivos

- **Una zona** (`text/select`): su selector **Preajuste**. Elegir un preajuste
  lo envía a la zona; un preajuste elegido en otro lugar lo actualiza.
- **Un canal regulable**: una luz con **Luz** (encendido/apagado) y **Brillo**
  (0 a 100 %). Al volver a encenderla recupera su último nivel.
- **Un canal de relé**: un **Interruptor** (encendido/apagado).
- **Una zona de persiana**: una **Persiana** con abrir, cerrar y parar. Su
  estado es el último de los tres preajustes visto en el bus: no hay posición.

Tras un preajuste, Gladys pide a la pasarela los niveles de los canales de la
zona, para que las luces muestren lo que hizo el preajuste.

## Escenas

### Desencadenante

**Preajuste Dynalite elegido**: se eligió un preajuste en el bus con un pulsador
de pared, un temporizador u otro sistema, nunca por la propia Gladys. Se
dispara para todas las zonas, incluso las no descritas en Gladys: un pulsador
puede lanzar cualquier escena de Gladys. Filtre por **Zona**, **Número de
zona** o **Número de preajuste**; la escena recibe el **Número de zona**, el
**Número de preajuste** y el **Nombre del preajuste**. Un pulsador que repite
el mismo preajuste en menos de un segundo dispara una sola vez.

### Acción

**Elegir un preajuste Dynalite**: elige un preajuste de una zona con el fundido
que usted desee, hasta 1310 segundos (un despertar suave, una larga atenuación
por la noche). Deje **Fundido (segundos)** vacío para usar el fundido de la
zona. Se acepta cualquier **Número de preajuste** de 1 a 255, incluso uno que
el selector no incluya.

## Widget del panel

**Preajustes Dynalite** muestra los preajustes de una zona en el panel, cada uno
con un toque, el actual marcado, con los canales de la zona como mosaicos en
directo. **Preajustes mostrados** elige hasta cuatro preajustes (si no, los
cuatro primeros de la zona); **Mostrar los canales** oculta los mosaicos.

## Probar la conexión

El botón **Probar la conexión** se conecta a la pasarela, pide su preajuste a
cada zona e indica cuántas respondieron, qué zonas ha visto en el bus desde el
inicio (y cuáles aún no están descritas) y qué se ignoró del campo **Zonas**. Es
la forma más rápida de encontrar los números de zona de una instalación: pulse
algunos pulsadores de pared y luego el botón. La prueba se muestra en rojo cuando ninguna zona responde y no se ha visto nada en el bus.

## Límites

- Una pasarela por Gladys. La integración usa los mensajes lógicos DyNet 1
  (zonas, preajustes, canales); no programa la instalación, que sigue siendo
  tarea de DLight.
- Los preajustes de una zona, sus canales y sus nombres son los que usted
  describe: DyNet no permite enumerarlos.
- Una persiana no tiene posición, solo la última apertura, cierre o parada
  vista.
- Una zona que no responde a la petición de preajuste (algunas no lo hacen)
  funciona igualmente: su estado viene del bus.
- Los mensajes se envían con 200 ms de intervalo, ya que el bus RS-485 detrás de
  la pasarela funciona a 9600 baudios.

## Solución de problemas

- **«La pasarela Dynalite no responde»**: compruebe la dirección y el puerto, y
  que la pasarela acepte una conexión TCP (algunos modelos solo admiten un
  cliente a la vez: cierre DLight o cualquier otro cliente).
- **Una luz no sigue un preajuste**: compruebe los números de canal; ejecute
  «Probar la conexión» para ver si la zona responde.
- Más detalles en los registros de la integración (Gladys, **Integraciones**, la
  integración, **Registros**), con `LOG_LEVEL=debug` para cada trama DyNet.

## Créditos

La codificación DyNet sigue
[python-dynalite-devices](https://github.com/ziv1234/python-dynalite-devices)
(MIT, Troy Kelly y Ziv), la biblioteca de la integración Dynalite de Home
Assistant. Philips y Dynalite son marcas de Signify; la integración no está
afiliada a Signify.
