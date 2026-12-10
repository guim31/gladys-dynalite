# DyNet reference frames

`dynalite-devices-frames.json` holds frames built by
[python-dynalite-devices](https://github.com/ziv1234/python-dynalite-devices)
(MIT, Troy Kelly and Ziv), the library of the Home Assistant Dynalite
integration, with its `DynetPacket` builders (`select_area_preset_packet`,
`set_channel_level_packet`, `request_channel_level_packet`,
`request_area_preset_packet`, `report_channel_level_packet`,
`report_area_preset_packet`). `test/dynet.test.js` checks that `src/dynet.js`
builds the same bytes and decodes them back.

They were generated from a clone of that repository with a short Python script
calling the builders above for the areas, presets, channels, levels and fades
listed in the file (fades that are not a whole number of 20 ms ticks are
avoided: the library truncates a floating-point division there).

The first frame of `test/dynet.test.js` (`1C 01 20 00 00 00 FF C4`, preset 1
of area 1 with a 0.64 s fade) is the example of the DyNet 1 opcode
documentation.

No hardware was used: these frames were not captured on a real bus.
