// Reads STEP, IGES and BREP files in the background so the app stays responsive.
importScripts('occt-import-js.js');
let engine = null;
onmessage = async ({ data: { id, type, bytes } }) => {
  try {
    engine = engine || (await occtimportjs({ locateFile: (n) => n }));
    const p = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0008, angularDeflection: 0.35 };
    const r = type === 'step' ? engine.ReadStepFile(bytes, p) : type === 'iges' ? engine.ReadIgesFile(bytes, p) : engine.ReadBrepFile(bytes, p);
    postMessage({ id, result: r });
  } catch (e) { postMessage({ id, error: 'The CAD engine could not read it (' + (e.message || e) + ').' }); }
};
