// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseCapabilities } from "../../src/catalog";
import { NLSC_LAYERS, NLSC_MAX_ZOOM_BY_CODE } from "../../src/layers";

// Minimal WMTS Capabilities scaffolding — only the bits parseCapabilities reads.
function makeXml(opts: {
  layers: Array<{
    code: string;
    title?: string;
    format?: string;
    matrixSetRef?: string;
    limits?: number[]; // TileMatrix identifiers (numbers) to include in TileMatrixSetLimits
  }>;
  matrixSets?: Array<{ id: string; matrixIds: string[] }>;
}): string {
  const layerXml = opts.layers
    .map((l) => {
      const setRef = l.matrixSetRef ?? "GoogleMapsCompatible";
      const limitsXml = l.limits
        ? `<TileMatrixSetLimits>${l.limits
            .map((z) => `<TileMatrixLimits><TileMatrix>${z}</TileMatrix></TileMatrixLimits>`)
            .join("")}</TileMatrixSetLimits>`
        : "";
      return `<Layer>
        <ows:Title>${l.title ?? l.code}</ows:Title>
        <ows:Identifier>${l.code}</ows:Identifier>
        <Format>${l.format ?? "image/jpeg"}</Format>
        <TileMatrixSetLink>
          <TileMatrixSet>${setRef}</TileMatrixSet>
          ${limitsXml}
        </TileMatrixSetLink>
      </Layer>`;
    })
    .join("");

  const setsXml = (opts.matrixSets ?? [])
    .map(
      (s) => `<TileMatrixSet>
        <ows:Identifier>${s.id}</ows:Identifier>
        ${s.matrixIds
          .map((id) => `<TileMatrix><ows:Identifier>${id}</ows:Identifier></TileMatrix>`)
          .join("")}
      </TileMatrixSet>`,
    )
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
    <Capabilities xmlns="http://www.opengis.net/wmts/1.0"
                  xmlns:ows="http://www.opengis.net/ows/1.1">
      <Contents>
        ${layerXml}
        ${setsXml}
      </Contents>
    </Capabilities>`;
}

describe("parseCapabilities maxZoom resolution", () => {
  it("uses the referenced TileMatrixSet's intrinsic max when limits are absent (NLSC's actual layout)", () => {
    const xml = makeXml({
      layers: [{ code: "EMAP5" }],
      matrixSets: [
        {
          id: "GoogleMapsCompatible",
          matrixIds: Array.from({ length: 20 }, (_, i) => String(i)), // 0..19
        },
      ],
    });
    const [layer] = parseCapabilities(xml);
    expect(layer.code).toBe("EMAP5");
    expect(layer.maxZoom).toBe(19);
  });

  it("prefers per-layer TileMatrixSetLimits over the matrix set's max", () => {
    const xml = makeXml({
      layers: [{ code: "LANDSECT2", limits: [0, 1, 2, 14, 15] }],
      matrixSets: [
        {
          id: "GoogleMapsCompatible",
          matrixIds: Array.from({ length: 20 }, (_, i) => String(i)),
        },
      ],
    });
    const [layer] = parseCapabilities(xml);
    expect(layer.maxZoom).toBe(15);
  });

  it("parses prefixed TileMatrix identifiers (\"SetName:N\") correctly", () => {
    const xml = makeXml({
      layers: [{ code: "FOO" }],
      matrixSets: [
        {
          id: "GoogleMapsCompatible",
          matrixIds: ["GoogleMapsCompatible:0", "GoogleMapsCompatible:18"],
        },
      ],
    });
    const [layer] = parseCapabilities(xml);
    expect(layer.maxZoom).toBe(18);
  });

  it("falls back to 19 when neither limits nor a matching matrix set are present", () => {
    const xml = makeXml({
      layers: [{ code: "ORPHAN", matrixSetRef: "UnknownSet" }],
      matrixSets: [],
    });
    const [layer] = parseCapabilities(xml);
    expect(layer.maxZoom).toBe(19);
  });

  // Regression: a WMTS server emitting `<wmts:Layer>` / `<wmts:TileMatrixSet>`
  // would have been silently skipped by `getElementsByTagName` (qualified-name
  // match). The traversal now uses `getElementsByTagNameNS("*", ...)`.
  it("parses prefixed <wmts:Layer> / <wmts:TileMatrixSet> elements", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <wmts:Capabilities xmlns:wmts="http://www.opengis.net/wmts/1.0"
                        xmlns:ows="http://www.opengis.net/ows/1.1">
        <wmts:Contents>
          <wmts:Layer>
            <ows:Title>Prefixed</ows:Title>
            <ows:Identifier>PFX</ows:Identifier>
            <wmts:Format>image/png</wmts:Format>
            <wmts:TileMatrixSetLink>
              <wmts:TileMatrixSet>GoogleMapsCompatible</wmts:TileMatrixSet>
            </wmts:TileMatrixSetLink>
          </wmts:Layer>
          <wmts:TileMatrixSet>
            <ows:Identifier>GoogleMapsCompatible</ows:Identifier>
            <wmts:TileMatrix><ows:Identifier>0</ows:Identifier></wmts:TileMatrix>
            <wmts:TileMatrix><ows:Identifier>17</ows:Identifier></wmts:TileMatrix>
          </wmts:TileMatrixSet>
        </wmts:Contents>
      </wmts:Capabilities>`;
    const layers = parseCapabilities(xml);
    expect(layers.length).toBe(1);
    expect(layers[0].code).toBe("PFX");
    expect(layers[0].format).toBe("png");
    expect(layers[0].maxZoom).toBe(17);
  });

  it("prefers GoogleMapsCompatible over other TileMatrixSetLinks", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <Capabilities xmlns="http://www.opengis.net/wmts/1.0"
                    xmlns:ows="http://www.opengis.net/ows/1.1">
        <Contents>
          <Layer>
            <ows:Title>Multi CRS</ows:Title>
            <ows:Identifier>MULTI</ows:Identifier>
            <Format>image/png</Format>
            <TileMatrixSetLink>
              <TileMatrixSet>EPSG:3826</TileMatrixSet>
              <TileMatrixSetLimits>
                <TileMatrixLimits><TileMatrix>15</TileMatrix></TileMatrixLimits>
              </TileMatrixSetLimits>
            </TileMatrixSetLink>
            <TileMatrixSetLink>
              <TileMatrixSet>GoogleMapsCompatible</TileMatrixSet>
            </TileMatrixSetLink>
          </Layer>
          <TileMatrixSet>
            <ows:Identifier>GoogleMapsCompatible</ows:Identifier>
            <TileMatrix><ows:Identifier>0</ows:Identifier></TileMatrix>
            <TileMatrix><ows:Identifier>19</ows:Identifier></TileMatrix>
          </TileMatrixSet>
        </Contents>
      </Capabilities>`;
    const [layer] = parseCapabilities(xml);
    expect(layer.maxZoom).toBe(19);
  });

  it("uses official NLSC per-layer maxZoom caps on seed defaults", () => {
    const byCode = Object.fromEntries(NLSC_LAYERS.map((l) => [l.code, l.maxZoom]));
    expect(byCode.EMAP5).toBe(19);
    expect(byCode.TOWN).toBe(17);
    expect(byCode.CITY).toBe(17);
  });

  it("clamps NLSC catalog layers without explicit limits to NLSC_MAX_ZOOM_BY_CODE", () => {
    const codes = [
      "B100000",
      "EMAP5_OPENDATA",
      "EMAP6_OPENDATA",
      "B50000",
      "MB5000",
      "B25000",
      "CITY",
      "TOWN",
      "LANDSECT",
      "LUIMAP",
      "B5000",
      "EMAP",
      "Village",
      "CUSTOM_19",
    ];
    const xml = makeXml({
      layers: codes.map((code) => ({ code })),
      matrixSets: [
        {
          id: "GoogleMapsCompatible",
          matrixIds: Array.from({ length: 20 }, (_, i) => String(i)),
        },
      ],
    });
    const parsed = Object.fromEntries(parseCapabilities(xml).map((l) => [l.code, l.maxZoom]));
    expect(parsed.B100000).toBe(14);
    expect(parsed.EMAP5_OPENDATA).toBe(15);
    expect(parsed.EMAP6_OPENDATA).toBe(15);
    expect(parsed.B50000).toBe(15);
    expect(parsed.MB5000).toBe(16);
    expect(parsed.B25000).toBe(16);
    expect(parsed.CITY).toBe(17);
    expect(parsed.TOWN).toBe(17);
    expect(parsed.LANDSECT).toBe(18);
    expect(parsed.LUIMAP).toBe(18);
    expect(parsed.B5000).toBe(18);
    expect(parsed.EMAP).toBe(19);
    expect(parsed.Village).toBe(19);
    expect(parsed.CUSTOM_19).toBe(19);
    expect(NLSC_MAX_ZOOM_BY_CODE.TOWN).toBe(17);
    expect(NLSC_MAX_ZOOM_BY_CODE.CITY).toBe(17);
  });

  it("still honors explicit TileMatrixSetLimits over NLSC_MAX_ZOOM_BY_CODE", () => {
    const xml = makeXml({
      layers: [{ code: "TOWN", limits: [0, 1, 18] }],
      matrixSets: [
        {
          id: "GoogleMapsCompatible",
          matrixIds: Array.from({ length: 20 }, (_, i) => String(i)),
        },
      ],
    });
    const [layer] = parseCapabilities(xml);
    expect(layer.maxZoom).toBe(18);
  });
});
