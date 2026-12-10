# Philips Dynalite

Control a **Philips Dynalite** lighting installation from Gladys, on the local
network, through a Dynalite Ethernet gateway (PDEG, DDNG or any gateway that
relays the DyNet bus over TCP): the presets of each area, every dimmable
channel, relay channels, and blinds or curtains driven by presets. What happens
on the bus (a wall panel, a timer, another system) shows up in Gladys right
away.

> **Developed without the hardware: feedback welcome.** The integration was
> written from the DyNet 1 protocol and tested against a simulated gateway, not
> on a real installation. Tell us how it behaves on
> [GitHub](https://github.com/guim31/gladys-dynalite/issues).

This integration is not affiliated with Signify (Philips Dynalite).

## Requirements

- Gladys Assistant 5.2.0 or later.
- A Dynalite Ethernet gateway on the network Gladys can reach, with its TCP
  port open (12345 by default, set in DLight or in the gateway web page).
- The area numbers of the installation, and for each area the channels and
  presets to control. Your installer's DLight project lists them; the "Test the
  connection" button also lists the areas it sees on the bus.

## Installation

1. In Gladys, open **Integrations**, then **Install from GitHub**.
2. Enter `https://github.com/guim31/gladys-dynalite`.
3. Open the configuration of the integration, fill in the gateway address and
   the areas, then save.
4. Open the **Discovery** tab and add the devices you want.

## Configuration

### Describing the areas

The **Areas** field describes what Gladys controls, on one line: areas are
separated by `;`, the parts of an area by `|`. An area starts with its number
(1 to 255) and an optional name, then any of these parts (the keywords are in
English, whatever the language):

| Part                       | Meaning                                                                        |
| -------------------------- | ------------------------------------------------------------------------------ |
| `channels 1-3, 4=Floor`    | dimmable channels: one light each, with a name if you give one                 |
| `switches 5, 6=Fan`        | relay channels: on/off only                                                    |
| `presets 1=Day, 2, 4=Off`  | the presets offered by the area selector (1=On, 2, 3, 4=Off when absent)       |
| `fade 1.5`                 | the fade of the area, in seconds (the general setting otherwise)               |
| `cover` or `cover 1, 2, 4` | a blind or a curtain: the open, close and stop presets (1, 2 and 4 by default) |

Example:

```
1 Living room | channels 1-3, 4=Floor lamp | presets 1=Day, 2=Evening, 4=Off | fade 2 ; 2 Kitchen | switches 5 ; 5 Office blind | cover
```

A mistake never blocks the rest: the part in error is ignored, written in the
logs and shown by "Test the connection".

### Other settings

- **Gateway address** and **Gateway port**: where the gateway listens.
- **Default fade**: the fade of the presets and levels Gladys sends, unless an
  area sets its own. A level change carries 5.1 seconds of fade at most (the
  limit of the DyNet message).
- **Refresh of the levels**: the bus reports most changes by itself; Gladys
  also asks every area for its preset and levels at this interval, to catch
  what the bus does not say.
- **Language of the device names**: the names given to new devices and
  features. They are frozen in Gladys once a device is added.

## Devices

- **An area** (`text/select`): its **Preset** selector. Choosing a preset sends
  it to the area; a preset chosen elsewhere updates it.
- **A dimmable channel**: a light with **Light** (on/off) and **Brightness**
  (0 to 100 %). Turning it on again restores its last level.
- **A relay channel**: a **Switch** (on/off).
- **A cover area**: a **Blind** with open, close and stop. Its state is the
  last of the three presets seen on the bus: there is no position.

After a preset, Gladys asks the gateway for the levels of the channels of the
area, so the lights show what the preset did.

## Scenes

### Trigger

**Dynalite preset selected**: a preset was chosen on the bus by a wall panel, a
timer or another system, never by Gladys itself. It fires for every area, even
those not described in Gladys: a panel button can start any Gladys scene.
Filter by **Area**, **Area number** or **Preset number**; the scene receives the
**Area number**, the **Preset number** and the **Preset name**. A panel
repeating the same preset within a second fires once.

### Action

**Select a Dynalite preset**: selects a preset of an area with the fade of your
choice, up to 1310 seconds (a slow wake-up, a long evening dim). Leave **Fade
(seconds)** empty for the fade of the area. Any **Preset number** from 1 to 255
is accepted, even one the selector does not list.

## Dashboard widget

**Dynalite presets** puts the presets of an area on the dashboard, one tap each,
the current one marked by a check, with the channels of the area as live
tiles. **Presets shown** picks up to four presets (the first four of the area
otherwise); **Show the channels** hides the tiles.

## Test the connection

The **Test the connection** button connects to the gateway, asks every area for
its preset, and tells how many answered, which areas it has seen on the bus
since the start (and which are not described yet), and what the **Areas** field
contains that was ignored. It is the quickest way to find the area numbers of
an installation: press a few wall panels, then press the button. The test turns red when no area answers and nothing has been seen on the bus.

## Limits

- One gateway per Gladys. The integration talks DyNet 1 logical messages
  (areas, presets, channels); it does not program the installation, which stays
  the job of DLight.
- The presets of an area, its channels and their names are what you describe:
  DyNet has no way to list them.
- A cover has no position, only the last open, close or stop seen.
- An area that does not answer the preset request (some do not) still works:
  its state comes from the bus.
- Messages are sent 200 ms apart, as the RS-485 bus behind the gateway runs at
  9600 bauds.

## Troubleshooting

- **"The Dynalite gateway does not answer"**: check the address and port, and
  that the gateway accepts a TCP connection (only one client at a time on some
  models: close DLight or any other client).
- **A light does not follow a preset**: check the channel numbers; run "Test the
  connection" to see whether the area answers.
- More details in the logs of the integration (Gladys, **Integrations**, the
  integration, **Logs**), with `LOG_LEVEL=debug` for every DyNet frame.

## Credits

The DyNet encoding follows
[python-dynalite-devices](https://github.com/ziv1234/python-dynalite-devices)
(MIT, Troy Kelly and Ziv), the library of the Home Assistant Dynalite
integration. Philips and Dynalite are trademarks of Signify; the integration is
not affiliated with Signify.
