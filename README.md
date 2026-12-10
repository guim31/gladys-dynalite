# Philips Dynalite for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for **Philips
Dynalite** lighting installations, on the local network, through a Dynalite
Ethernet gateway (PDEG, DDNG or any gateway relaying the DyNet bus over TCP,
port 12345 by default).

![Philips Dynalite](cover.png)

> **Developed without the hardware: feedback welcome.** It was written from the
> DyNet 1 protocol and tested against a simulated gateway speaking real DyNet
> frames, not on a real installation. Please report how it behaves in the
> [issues](https://github.com/guim31/gladys-dynalite/issues).

## What it does

- **Areas**: a preset selector per area; a preset chosen on a wall panel or by
  another system shows up in Gladys at once.
- **Channels**: one dimmable light (on/off and brightness) or one relay switch
  per channel, with the levels asked again after every preset.
- **Blinds and curtains** driven by three presets (open, close, stop).
- **Scene trigger** "Dynalite preset selected", for every area of the bus, so a
  wall panel can start any Gladys scene.
- **Scene action** "Select a Dynalite preset", with a fade of up to 1310 s.
- **Dashboard widget** "Dynalite presets": the presets of an area in one tap and
  its channels live.
- **"Test the connection"**: which areas answer, which areas are seen on the bus.

## Requirements

- Gladys Assistant 5.2.0 or later.
- A Dynalite Ethernet gateway reachable from Gladys, with its TCP port open.
- The area, channel and preset numbers of the installation (the DLight project
  lists them; "Test the connection" lists the areas seen on the bus).

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-dynalite`. Fill in the gateway address and
describe the areas, then add the devices from the **Discovery** tab. The
[documentation](docs/en.md) explains the areas syntax
([français](docs/fr.md), [Deutsch](docs/de.md), [español](docs/es.md)).

## Limits

- One gateway per Gladys; DyNet 1 logical messages only (areas, presets,
  channels). The installation itself is programmed with DLight.
- DyNet cannot list areas, channels or presets: they are described in the
  configuration.
- Blinds have no position, only the last open, close or stop seen.
- Messages are sent 200 ms apart (the RS-485 bus runs at 9600 bauds).

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
```

The tests run the integration against the SDK's fake Gladys and a fake gateway
on 127.0.0.1 (`test/helpers/fakePdeg.js`); `test/dynet.test.js` checks the
frames byte for byte against the reference library (see
`test/fixtures/dynet/README.md`).

## Credits

- The DyNet encoding follows
  [python-dynalite-devices](https://github.com/ziv1234/python-dynalite-devices)
  (MIT, Troy Kelly and Ziv), the library of the
  [Home Assistant Dynalite integration](https://www.home-assistant.io/integrations/dynalite/)
  (Apache 2.0).
- Cover: the Dynalite logo as published on [dynalite.com](https://dynalite.com/)
  (a trademark of Signify).
- Built on the official
  [integration template](https://github.com/GladysAssistant/integration-template-js)
  and [SDK](https://github.com/GladysAssistant/integration-sdk-js).

This integration is not affiliated with Signify. Philips and Dynalite are
trademarks of Signify.

## License

[Apache 2.0](LICENSE)
