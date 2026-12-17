#!/usr/bin/env python3
"""
Builds the QGIS project for ONE farm: farm layers from the read-only views, styled, with WMS/WFS
publishing switched on and a printable A4 layout. Run with the interpreter that has PyQGIS:

    QT_QPA_PLATFORM=offscreen python3 scripts/qgis/make_project.py \
        --farm-id <uuid> --service travex_farm --out projects/<uuid>.qgs [--basemap-xyz URL]

The project stores NO password. Layers refer to a PostgreSQL *service* (see pg_service.conf and the
docs): QGIS Desktop/Server look the credentials up there. The service must connect as the farm's
qgis_<id> role (npm run qgis:provision), which is what keeps this farm's project from reading others.
"""
import argparse
import os
import re
import sys

from qgis.core import (
    Qgis, QgsApplication, QgsCategorizedSymbolRenderer, QgsCoordinateReferenceSystem, QgsCoordinateTransform, QgsDataSourceUri,
    QgsFillSymbol, QgsLayoutItemLabel, QgsLayoutItemMap, QgsLayoutItemPage, QgsLayoutPoint, QgsLayoutSize,
    QgsMarkerSymbol, QgsPalLayerSettings, QgsPrintLayout, QgsProject, QgsRasterLayer, QgsReadWriteContext,
    QgsRendererCategory, QgsRectangle, QgsSingleSymbolRenderer, QgsTextFormat, QgsUnitTypes,
    QgsVectorLayer, QgsVectorLayerSimpleLabeling, QgsWkbTypes,
)
from qgis.PyQt.QtCore import QRectF
from qgis.PyQt.QtGui import QColor, QFont

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


def pg_layer(service: str, schema: str, view: str, geometry: str, wkb, title: str, key: str = "id") -> QgsVectorLayer:
    uri = QgsDataSourceUri()
    uri.setConnection(service, "", "", "")  # service only: no host, user or password in the project file
    uri.setDataSource(schema, view, geometry, "", key)
    uri.setSrid("4326")
    uri.setWkbType(wkb)
    layer = QgsVectorLayer(uri.uri(False), title, "postgres")
    if not layer.isValid():
        raise SystemExit(f"Layer {schema}.{view} is not valid: {layer.error().summary()}")
    layer.setReadOnly(True)
    return layer


def label(layer: QgsVectorLayer, expression: str, size: float = 8) -> None:
    fmt = QgsTextFormat()
    fmt.setFont(QFont("DejaVu Sans"))
    fmt.setSize(size)
    fmt.setColor(QColor("#0b1220"))
    fmt.buffer().setEnabled(True)
    fmt.buffer().setColor(QColor("#ffffff"))
    fmt.buffer().setSize(1.0)
    settings = QgsPalLayerSettings()
    settings.fieldName = expression
    settings.isExpression = True
    settings.setFormat(fmt)
    # Beside the dot, not on top of it: the white halo would otherwise bury the marker.
    settings.placement = Qgis.LabelPlacement.AroundPoint
    settings.dist = 2.2
    layer.setLabeling(QgsVectorLayerSimpleLabeling(settings))
    layer.setLabelsEnabled(True)


def style_geofences(layer: QgsVectorLayer) -> None:
    keep_in = QgsFillSymbol.createSimple({"color": "16,185,129,40", "outline_color": "#10b981", "outline_width": "0.8"})
    keep_out = QgsFillSymbol.createSimple({"color": "239,68,68,50", "outline_color": "#ef4444", "outline_width": "0.8", "outline_style": "dash"})
    layer.setRenderer(QgsCategorizedSymbolRenderer("type", [
        QgsRendererCategory("KEEP_IN", keep_in, "Keep in"),
        QgsRendererCategory("KEEP_OUT", keep_out, "Keep out"),
    ]))


def style_animals(layer: QgsVectorLayer) -> None:
    def dot(color: str) -> QgsMarkerSymbol:
        return QgsMarkerSymbol.createSimple({"name": "circle", "size": "3.4", "color": color, "outline_color": "#ffffff", "outline_width": "0.4"})
    layer.setRenderer(QgsCategorizedSymbolRenderer('CASE WHEN "online" THEN \'online\' ELSE \'offline\' END', [
        QgsRendererCategory("online", dot("#10b981"), "Online"),
        QgsRendererCategory("offline", dot("#64748b"), "Offline"),
    ]))
    label(layer, '"tagNumber"')


def style_points(layer: QgsVectorLayer, color: str, size: str) -> None:
    layer.setRenderer(QgsSingleSymbolRenderer(QgsMarkerSymbol.createSimple(
        {"name": "circle", "size": size, "color": color, "outline_style": "no"})))


def add_layout(project: QgsProject, title: str, extent: QgsRectangle) -> None:
    layout = QgsPrintLayout(project)
    layout.initializeDefaults()
    layout.setName("Farm map")
    page = layout.pageCollection().page(0)
    page.setPageSize("A4", QgsLayoutItemPage.Orientation.Landscape)
    map_item = QgsLayoutItemMap(layout)
    map_item.attemptSetSceneRect(QRectF(10, 20, 277, 175))
    map_item.setFrameEnabled(True)
    map_item.setExtent(extent)
    layout.addLayoutItem(map_item)
    heading = QgsLayoutItemLabel(layout)
    heading.setText(title)
    heading_format = QgsTextFormat()
    heading_format.setFont(QFont("DejaVu Sans"))
    heading_format.setSize(18)
    heading.setTextFormat(heading_format)
    heading.attemptMove(QgsLayoutPoint(10, 6, QgsUnitTypes.LayoutMillimeters))
    heading.attemptResize(QgsLayoutSize(277, 10, QgsUnitTypes.LayoutMillimeters))
    layout.addLayoutItem(heading)
    project.layoutManager().addLayout(layout)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--farm-id", required=True)
    parser.add_argument("--service", required=True, help="PostgreSQL service name defined in pg_service.conf")
    parser.add_argument("--out", required=True)
    parser.add_argument("--title", default="Farm map")
    parser.add_argument("--basemap-xyz", help="optional XYZ tile URL, e.g. https://tile.openstreetmap.org/{z}/{x}/{y}.png")
    parser.add_argument("--public-url", default="", help="service URL advertised in WMS/WFS capabilities")
    args = parser.parse_args()

    farm_id = args.farm_id.lower()
    if not UUID.match(farm_id):
        sys.exit("--farm-id must be a UUID")
    if not re.match(r"^[A-Za-z0-9_.-]{1,64}$", args.service):
        sys.exit("--service may contain only letters, digits, _ . -")
    schema = "qgis_" + farm_id.replace("-", "")

    app = QgsApplication([], False)
    app.initQgis()
    project = QgsProject()
    project.setCrs(QgsCoordinateReferenceSystem("EPSG:3857"))
    project.setTitle(args.title)

    layers = []
    if args.basemap_xyz:
        base = QgsRasterLayer(f"type=xyz&url={args.basemap_xyz}&zmax=19&zmin=0", "Basemap", "wms")
        if base.isValid():
            layers.append(base)
    geofences = pg_layer(args.service, schema, "geofences", "boundary", QgsWkbTypes.MultiPolygon, "geofences")
    tracks = pg_layer(args.service, schema, "tracks", "location", QgsWkbTypes.Point, "tracks")
    alerts = pg_layer(args.service, schema, "alerts", "location", QgsWkbTypes.Point, "alerts")
    animals = pg_layer(args.service, schema, "animals", "lastLocation", QgsWkbTypes.Point, "animals")
    style_geofences(geofences)
    style_points(tracks, "#38bdf8", "1.4")
    style_points(alerts, "#ef4444", "5")
    style_animals(animals)
    layers += [geofences, tracks, alerts, animals]  # bottom -> top
    for layer in layers:
        project.addMapLayer(layer)
    project.layerTreeRoot().setHasCustomLayerOrder(False)

    # Publish read-only OGC services. No transactions, no editing.
    project.writeEntry("WMSServiceCapabilities", "/", True)
    project.writeEntry("WMSServiceTitle", "/", args.title)
    project.writeEntry("WMSCrsList", "/", ["EPSG:4326", "EPSG:3857"])
    project.writeEntry("WMSMaxAtlasFeatures", "/", 1)
    if args.public_url:
        project.writeEntry("WMSUrl", "/", args.public_url)
        project.writeEntry("WFSUrl", "/", args.public_url)
    data_layers = [l.id() for l in (geofences, animals, alerts, tracks)]
    project.writeEntry("WFSLayers", "/", data_layers)
    project.writeEntry("WFSLayersPrecision", "/", {i: 6 for i in data_layers})
    project.writeEntry("WMSRestrictedLayers", "/", [])

    extent = QgsRectangle(-1.2e7, -1, 1.2e7, 1)  # replaced below with the data extent when there is data
    ext = geofences.extent()
    if not ext.isEmpty():
        to_map = QgsCoordinateTransform(geofences.crs(), project.crs(), project)
        extent = to_map.transformBoundingBox(ext)
        extent.scale(1.4)
    add_layout(project, args.title, extent)

    if not project.write(args.out):
        sys.exit(f"Could not write {args.out}")
    print(f"Wrote {args.out}: {', '.join(l.name() for l in layers)}", flush=True)

    # PyQGIS segfaults at interpreter teardown when layers and the layout outlive the application object (about
    # 5 runs in 6 here). The file is already written and checked, so release things in order and leave at once.
    project.layoutManager().clear()
    project.clear()
    del layers, geofences, tracks, alerts, animals, project
    app.exitQgis()
    os._exit(0)


if __name__ == "__main__":
    main()
