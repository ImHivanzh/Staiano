using System.Runtime.InteropServices;
using System.Text.Json;

if (args.Length != 3) return 2;
try
{
    var api = Path.GetFullPath(args[0]);
    if (!ApiPathPolicy.IsAllowed(api) || new FileInfo(args[1]).Length > 64L * 1024 * 1024) return 2;
    NativeLibrary.SetDllImportResolver(typeof(SU).Assembly, (name, _, _) => name == "SketchUpAPI" ? NativeLibrary.Load(api) : IntPtr.Zero);
    var input = JsonSerializer.Deserialize<ModelData>(File.ReadAllText(args[1]), new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    if (!ModelValidator.TryValidate(input, out var error)) { Console.Error.WriteLine(error); return 2; }
    SU.SUInitialize();
    var model = new Ref();
    try
    {
        SU.Check(SU.SUModelCreate(ref model));
        SU.Check(SU.SUModelGetEntities(model, out var root));
        SU.Check(SU.SUModelSetName(model, input.Name));
        SU.Check(SU.SUModelGetOptionsManager(model, out var options));
        SU.Check(SU.SUOptionsManagerGetOptionsProviderByName(options, "UnitsOptions", out var units));
        var unitValue = new Ref(); SU.Check(SU.SUTypedValueCreate(ref unitValue));
        try
        {
            SU.Check(SU.SUTypedValueSetInt32(unitValue, 4));
            SU.Check(SU.SUOptionsProviderSetValue(units, "LengthUnit", unitValue));
            SU.Check(SU.SUTypedValueSetInt32(unitValue, 0));
            SU.Check(SU.SUOptionsProviderSetValue(units, "LengthFormat", unitValue));
        }
        finally { SU.SUTypedValueRelease(ref unitValue); }
        var totalFaces = 0;
        var walls = 0;
        var wallChildGroups = 0;
        var logicalGroups = input.Meshes
            .Select((mesh, index) => (mesh, key: mesh.GroupId ?? $"mesh:{index}"))
            .GroupBy(item => item.key)
            .ToArray();
        foreach (var logicalGroup in logicalGroups)
        {
            var meshes = logicalGroup.Select(item => item.mesh).ToArray();
            var group = new Ref(); SU.Check(SU.SUGroupCreate(ref group));
            SU.Check(SU.SUEntitiesAddGroup(root, group));
            SU.Check(SU.SUGroupSetName(group, meshes[0].Name));
            if (!string.IsNullOrWhiteSpace(meshes[0].Tag))
                SU.Check(SU.SUDrawingElementSetLayer(SU.SUGroupToDrawingElement(group), LayerFactory.Get(model, meshes[0].Tag!)));
            SU.Check(SU.SUGroupGetEntities(group, out var entities));
            if (meshes.Length > 1 && SU.IsWall(meshes[0].Name))
            {
                var geometry = new Ref(); SU.Check(SU.SUGeometryInputCreate(ref geometry));
                try
                {
                    var points = meshes.SelectMany(mesh => SU.ToPoints(mesh.Points)).ToArray();
                    SU.Check(SU.SUGeometryInputSetVertices(geometry, (nuint)points.Length, points));
                    nuint offset = 0;
                    foreach (var mesh in meshes)
                    {
                        totalFaces += SU.AddFaces(geometry, mesh, offset, MaterialFactory.Create(model, mesh));
                        offset += (nuint)(mesh.Points.Length / 3);
                    }
                    SU.Check(SU.SUEntitiesFill(entities, geometry, true));
                }
                finally { SU.SUGeometryInputRelease(ref geometry); }
            }
            else for (var partIndex = 0; partIndex < meshes.Length; partIndex++)
            {
                var mesh = meshes[partIndex];
                var targetGroup = group;
                var targetEntities = entities;
                if (meshes.Length > 1)
                {
                    targetGroup = new Ref(); SU.Check(SU.SUGroupCreate(ref targetGroup));
                    SU.Check(SU.SUEntitiesAddGroup(entities, targetGroup));
                    SU.Check(SU.SUGroupSetName(targetGroup, $"{mesh.Name} · parte {partIndex + 1}"));
                    SU.Check(SU.SUGroupGetEntities(targetGroup, out targetEntities));
                }
                var geometry = new Ref(); SU.Check(SU.SUGeometryInputCreate(ref geometry));
                try
                {
                    var points = SU.ToPoints(mesh.Points);
                    SU.Check(SU.SUGeometryInputSetVertices(geometry, (nuint)points.Length, points));
                    totalFaces += SU.AddFaces(geometry, mesh, 0, null);
                    SU.Check(SU.SUEntitiesFill(targetEntities, geometry, true));
                }
                finally { SU.SUGeometryInputRelease(ref geometry); }
                var material = MaterialFactory.Create(model, mesh);
                SU.Check(SU.SUDrawingElementSetMaterial(SU.SUGroupToDrawingElement(targetGroup), material));
            }
            if (SU.IsWall(meshes[0].Name))
            {
                SU.Check(SU.SUEntitiesGetNumGroups(entities, out var children));
                walls++;
                wallChildGroups += (int)children;
                if (children != 0) throw new Exception("Un muro deve restare un solo gruppo SketchUp.");
            }
        }
        if (input.Background is { } background)
        {
            var image = new Ref(); SU.Check(SU.SUImageCreateFromFile(ref image, background.File));
            SU.Check(SU.SUImageGetDimensions(image, out var originalWidth, out var originalHeight));
            var transform = new Transform { Values = [background.WidthM / 0.0254 / originalWidth, 0, 0, 0, 0, background.HeightM / 0.0254 / originalHeight, 0, 0, 0, 0, 1, 0, background.X / 0.0254, -(background.Y + background.HeightM) / 0.0254, -0.002 / 0.0254, 1] };
            SU.Check(SU.SUImageSetTransform(image, ref transform));
            SU.Check(SU.SUEntitiesAddImage(root, image));
        }
        SU.Check(SU.SUEntitiesGetBoundingBox(root, out var bounds));
        var target = new Point((bounds.Min.X + bounds.Max.X) / 2, (bounds.Min.Y + bounds.Max.Y) / 2, (bounds.Min.Z + bounds.Max.Z) / 2);
        var span = Math.Max(1, Math.Max(bounds.Max.X - bounds.Min.X, Math.Max(bounds.Max.Y - bounds.Min.Y, bounds.Max.Z - bounds.Min.Z)));
        var eye = new Point(target.X + span * 1.2, target.Y - span * 1.4, target.Z + span * 1.1);
        var up = new Point(0, 0, 1);
        var camera = new Ref(); SU.Check(SU.SUCameraCreate(ref camera));
        try
        {
            SU.Check(SU.SUCameraSetOrientation(camera, ref eye, ref target, ref up));
            SU.Check(SU.SUCameraSetPerspectiveFrustumFOV(camera, 40));
            SU.Check(SU.SUModelSetCamera(model, ref camera));
        }
        finally { if (camera.Ptr != IntPtr.Zero) SU.SUCameraRelease(ref camera); }
        SU.Check(SU.SUModelSaveToFile(model, args[2]));
        var verified = new Ref();
        try
        {
            SU.Check(SU.SUModelCreateFromFile(ref verified, args[2]));
            SU.Check(SU.SUModelGetEntities(verified, out var entities));
            SU.Check(SU.SUEntitiesGetNumGroups(entities, out var groups));
            SU.Check(SU.SUEntitiesGetNumImages(entities, out var images));
            if (groups != (nuint)logicalGroups.Length || images != (nuint)(input.Background == null ? 0 : 1)) throw new Exception("Verifica del modello SKP non superata.");
            File.WriteAllText(args[2] + ".info.json", JsonSerializer.Serialize(new { groups = (ulong)groups, images = (ulong)images, faces = totalFaces, savedFaces = SU.CountFaces(entities), walls, wallChildGroups }));
        }
        finally { if (verified.Ptr != IntPtr.Zero) SU.SUModelRelease(ref verified); }
    }
    finally { if (model.Ptr != IntPtr.Zero) SU.SUModelRelease(ref model); SU.SUTerminate(); }
    return 0;
}
catch (Exception error) { Console.Error.WriteLine("Esportazione SketchUp non riuscita: " + error.Message); return 1; }

record ModelData(string Name, MeshData[] Meshes, BackgroundData? Background);
/// <summary>Faces: ogni faccia è un elenco di anelli (il primo è il contorno, gli altri fori) di indici in Points (metri, xyz).</summary>
record MeshData(string Name, double[] Points, int[][][] Faces, int[] Color, string? GroupId = null, string? MaterialName = null, string? Tag = null);
record BackgroundData(string File, double WidthM, double HeightM, double X, double Y);
static class ApiPathPolicy
{
    /// <summary>Accetta solo SketchUpAPI.dll sotto %ProgramFiles%\SketchUp* oppure nella directory di SKETCHUP_API_DIR.</summary>
    public static bool IsAllowed(string api)
    {
        if (Path.GetFileName(api) != "SketchUpAPI.dll") return false;
        var directory = Path.GetDirectoryName(api);
        if (string.IsNullOrEmpty(directory)) return false;
        // SKETCHUP_API_DIR e' impostata dall'operatore/amministratore di questa postazione
        // (sketchup-server.ts): quel path resta trust dell'operatore, non una verifica di provenienza.
        var configured = Environment.GetEnvironmentVariable("SKETCHUP_API_DIR");
        if (!string.IsNullOrWhiteSpace(configured) && string.Equals(directory, Path.GetFullPath(configured), StringComparison.OrdinalIgnoreCase)) return true;
        var programFiles = Environment.GetEnvironmentVariable("ProgramFiles") ?? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        if (string.IsNullOrWhiteSpace(programFiles)) return false;
        var relative = Path.GetRelativePath(Path.GetFullPath(programFiles), directory);
        if (Path.IsPathRooted(relative)) return false;
        var first = relative.Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries)[0];
        return first.StartsWith("SketchUp", StringComparison.OrdinalIgnoreCase);
    }
}
static class ModelValidator
{
    // Cap allineati a sketchup-schema.ts: max 10.000 mesh; somma delle lunghezze piatte di Points <= 3.000.000.
    const int MaxMeshes = 10_000;
    const long MaxTotalPoints = 3_000_000;
    public static bool TryValidate(ModelData? input, out string error)
    {
        error = "";
        if (input?.Meshes is null || input.Meshes.Length is 0 or > MaxMeshes || string.IsNullOrEmpty(input.Name)) { error = "Modello SketchUp non valido: mesh o nome mancanti."; return false; }
        long total = 0;
        foreach (var mesh in input.Meshes)
        {
            if (mesh is null || mesh.Name is null || mesh.Points is null || mesh.Points.Length == 0 || mesh.Points.Length % 3 != 0
                || mesh.Color is null || mesh.Color.Length != 4 || mesh.Color.Any(c => c is < 0 or > 255)
                || mesh.Faces is null || mesh.Faces.Any(f => f is null || f.Length == 0 || f.Any(l => l is null || l.Length == 0 || l.Any(i => i < 0 || i >= mesh.Points.Length / 3))))
            { error = "Modello SketchUp non valido: geometria, indici faccia o colore fuori intervallo."; return false; }
            total += mesh.Points.Length;
            if (total > MaxTotalPoints) { error = "Modello SketchUp troppo complesso."; return false; }
        }
        return true;
    }
}
[StructLayout(LayoutKind.Sequential)] struct Ref { public IntPtr Ptr; }
[StructLayout(LayoutKind.Sequential)] struct Point(double x, double y, double z) { public double X = x, Y = y, Z = z; }
[StructLayout(LayoutKind.Sequential)] struct Point2D { public double X, Y; }
[StructLayout(LayoutKind.Sequential)] struct MaterialInput { public nuint NumUvCoords; public Point2D Uv0, Uv1, Uv2, Uv3; public nuint Vertex0, Vertex1, Vertex2, Vertex3; public Ref Material; }
[StructLayout(LayoutKind.Sequential)] struct Bounds { public Point Min, Max; }
[StructLayout(LayoutKind.Sequential)] struct Color(byte r, byte g, byte b, byte a) { public byte R = r, G = g, B = b, A = a; }
[StructLayout(LayoutKind.Sequential)] struct Transform { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public double[] Values; }
static class MaterialFactory
{
    // Un solo SUMaterial per (nome, colore, opacità): niente materiali anonimi duplicati.
    static readonly Dictionary<string, Ref> Cache = [];
    public static Ref Create(Ref model, MeshData mesh)
    {
        var rgba = mesh.Color;
        var hex = $"#{rgba[0]:x2}{rgba[1]:x2}{rgba[2]:x2}";
        var name = !string.IsNullOrWhiteSpace(mesh.MaterialName)
            ? mesh.MaterialName
            : $"{DerivedPrefix(mesh.Name)}-{hex}";
        var key = $"{name}|{rgba[0]},{rgba[1]},{rgba[2]},{rgba[3]}";
        if (Cache.TryGetValue(key, out var cached)) return cached;
        var material = new Ref(); SU.Check(SU.SUMaterialCreate(ref material));
        SU.Check(SU.SUMaterialSetName(material, name));
        var color = new Color((byte)rgba[0], (byte)rgba[1], (byte)rgba[2], 255);
        SU.Check(SU.SUMaterialSetColor(material, ref color));
        SU.Check(SU.SUMaterialSetOpacity(material, rgba[3] / 255.0));
        SU.Check(SU.SUModelAddMaterials(model, 1, [material]));
        Cache[key] = material;
        return material;
    }
    static string DerivedPrefix(string groupName) =>
        groupName.Split([' ', '_', '-', '/'], StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "Mesh";
}
static class LayerFactory
{
    static readonly Dictionary<string, Ref> Cache = [];
    public static Ref Get(Ref model, string tag)
    {
        if (Cache.TryGetValue(tag, out var cached)) return cached;
        var layer = new Ref(); SU.Check(SU.SULayerCreate(ref layer));
        SU.Check(SU.SULayerSetName(layer, tag));
        SU.Check(SU.SUModelAddLayers(model, 1, [layer]));
        Cache[tag] = layer;
        return layer;
    }
}
static class SU
{
    public static void Check(int result) { if (result != 0) throw new Exception("SketchUp API: " + result); }
    /// <summary>Muri: prefisso storico "Muro N" e semantico "Muro_&lt;Stanza&gt;_n" (gruppo unico con facce intonaco/taglio).</summary>
    public static bool IsWall(string name) =>
        name.StartsWith("Muro_", StringComparison.Ordinal) || name.StartsWith("Muro ", StringComparison.Ordinal);
    public static Point[] ToPoints(double[] meters) => Enumerable.Range(0, meters.Length / 3).Select(i => new Point(meters[i * 3] / 0.0254, meters[i * 3 + 1] / 0.0254, meters[i * 3 + 2] / 0.0254)).ToArray();
    static Ref Loop(int[] indices, nuint offset)
    {
        var loop = new Ref(); Check(SULoopInputCreate(ref loop));
        foreach (var index in indices) Check(SULoopInputAddVertexIndex(loop, offset + (nuint)index));
        return loop;
    }
    /// <summary>Aggiunge facce piane vere (contorno + fori): niente bordi lisci o morbidi, altrimenti SketchUp le tratta da superfici curve e blocca Push/Pull.</summary>
    public static int AddFaces(Ref geometry, MeshData mesh, nuint offset, Ref? material)
    {
        foreach (var face in mesh.Faces)
        {
            var outer = Loop(face[0], offset);
            Check(SUGeometryInputAddFace(geometry, ref outer, out var index));
            foreach (var hole in face.Skip(1))
            {
                var inner = Loop(hole, offset);
                Check(SUGeometryInputFaceAddInnerLoop(geometry, index, ref inner));
            }
            if (material is not { } m) continue;
            var input = new MaterialInput { Material = m };
            Check(SUGeometryInputFaceSetFrontMaterial(geometry, index, ref input));
            Check(SUGeometryInputFaceSetBackMaterial(geometry, index, ref input));
        }
        return mesh.Faces.Length;
    }
    /// <summary>Facce realmente presenti nel modello salvato (gruppi inclusi): se SketchUp scarta una faccia non piana, il numero è inferiore a quello inviato.</summary>
    public static int CountFaces(Ref entities)
    {
        Check(SUEntitiesGetNumFaces(entities, out var faces));
        Check(SUEntitiesGetNumGroups(entities, out var count));
        var total = (int)faces;
        if (count == 0) return total;
        var groups = new Ref[count];
        Check(SUEntitiesGetGroups(entities, count, groups, out count));
        foreach (var group in groups) { Check(SUGroupGetEntities(group, out var inner)); total += CountFaces(inner); }
        return total;
    }
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesGetNumFaces(Ref entities, out nuint count);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesGetGroups(Ref entities, nuint len, [Out] Ref[] groups, out nuint count);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputFaceAddInnerLoop(Ref geometry, nuint face, ref Ref loop);
    [DllImport("SketchUpAPI")] public static extern void SUInitialize();
    [DllImport("SketchUpAPI")] public static extern void SUTerminate();
    [DllImport("SketchUpAPI")] public static extern int SUModelCreate(ref Ref model);
    [DllImport("SketchUpAPI")] public static extern int SUModelRelease(ref Ref model);
    [DllImport("SketchUpAPI")] public static extern int SUModelGetEntities(Ref model, out Ref entities);
    [DllImport("SketchUpAPI")] public static extern int SUModelSetName(Ref model, [MarshalAs(UnmanagedType.LPUTF8Str)] string name);
    [DllImport("SketchUpAPI")] public static extern int SUModelGetOptionsManager(Ref model, out Ref options);
    [DllImport("SketchUpAPI")] public static extern int SUOptionsManagerGetOptionsProviderByName(Ref options, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, out Ref provider);
    [DllImport("SketchUpAPI")] public static extern int SUOptionsProviderSetValue(Ref provider, [MarshalAs(UnmanagedType.LPUTF8Str)] string key, Ref value);
    [DllImport("SketchUpAPI")] public static extern int SUTypedValueCreate(ref Ref value);
    [DllImport("SketchUpAPI")] public static extern int SUTypedValueSetInt32(Ref value, int number);
    [DllImport("SketchUpAPI")] public static extern int SUTypedValueRelease(ref Ref value);
    [DllImport("SketchUpAPI")] public static extern int SUCameraCreate(ref Ref camera);
    [DllImport("SketchUpAPI")] public static extern int SUCameraRelease(ref Ref camera);
    [DllImport("SketchUpAPI")] public static extern int SUCameraSetOrientation(Ref camera, ref Point eye, ref Point target, ref Point up);
    [DllImport("SketchUpAPI")] public static extern int SUCameraSetPerspectiveFrustumFOV(Ref camera, double fov);
    [DllImport("SketchUpAPI")] public static extern int SUModelSetCamera(Ref model, ref Ref camera);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesGetBoundingBox(Ref entities, out Bounds bounds);
    [DllImport("SketchUpAPI")] public static extern int SUModelSaveToFile(Ref model, [MarshalAs(UnmanagedType.LPUTF8Str)] string file);
    [DllImport("SketchUpAPI")] public static extern int SUModelCreateFromFile(ref Ref model, [MarshalAs(UnmanagedType.LPUTF8Str)] string file);
    [DllImport("SketchUpAPI")] public static extern int SUGroupCreate(ref Ref group);
    [DllImport("SketchUpAPI")] public static extern int SUGroupSetName(Ref group, [MarshalAs(UnmanagedType.LPUTF8Str)] string name);
    [DllImport("SketchUpAPI")] public static extern int SUGroupGetEntities(Ref group, out Ref entities);
    [DllImport("SketchUpAPI")] public static extern Ref SUGroupToDrawingElement(Ref group);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesAddGroup(Ref entities, Ref group);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesFill(Ref entities, Ref geometry, [MarshalAs(UnmanagedType.I1)] bool weld);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesGetNumGroups(Ref entities, out nuint count);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesGetNumImages(Ref entities, out nuint count);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputCreate(ref Ref geometry);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputRelease(ref Ref geometry);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputSetVertices(Ref geometry, nuint count, [In] Point[] points);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputAddFace(Ref geometry, ref Ref loop, out nuint index);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputFaceSetFrontMaterial(Ref geometry, nuint face, ref MaterialInput material);
    [DllImport("SketchUpAPI")] public static extern int SUGeometryInputFaceSetBackMaterial(Ref geometry, nuint face, ref MaterialInput material);
    [DllImport("SketchUpAPI")] public static extern int SULoopInputCreate(ref Ref loop);
    [DllImport("SketchUpAPI")] public static extern int SULoopInputRelease(ref Ref loop);
    [DllImport("SketchUpAPI")] public static extern int SULoopInputAddVertexIndex(Ref loop, nuint index);
    [DllImport("SketchUpAPI")] public static extern int SULayerCreate(ref Ref layer);
    [DllImport("SketchUpAPI")] public static extern int SULayerSetName(Ref layer, [MarshalAs(UnmanagedType.LPUTF8Str)] string name);
    [DllImport("SketchUpAPI")] public static extern int SUModelAddLayers(Ref model, nuint count, [In] Ref[] layers);
    [DllImport("SketchUpAPI")] public static extern int SUDrawingElementSetLayer(Ref element, Ref layer);
    [DllImport("SketchUpAPI")] public static extern int SUMaterialSetName(Ref material, [MarshalAs(UnmanagedType.LPUTF8Str)] string name);
    [DllImport("SketchUpAPI")] public static extern int SUMaterialCreate(ref Ref material);
    [DllImport("SketchUpAPI")] public static extern int SUMaterialSetColor(Ref material, ref Color color);
    [DllImport("SketchUpAPI")] public static extern int SUMaterialSetOpacity(Ref material, double opacity);
    [DllImport("SketchUpAPI")] public static extern int SUModelAddMaterials(Ref model, nuint count, [In] Ref[] materials);
    [DllImport("SketchUpAPI")] public static extern int SUDrawingElementSetMaterial(Ref element, Ref material);
    [DllImport("SketchUpAPI")] public static extern int SUImageCreateFromFile(ref Ref image, [MarshalAs(UnmanagedType.LPUTF8Str)] string file);
    [DllImport("SketchUpAPI")] public static extern int SUImageGetDimensions(Ref image, out double width, out double height);
    [DllImport("SketchUpAPI")] public static extern int SUImageSetTransform(Ref image, ref Transform transform);
    [DllImport("SketchUpAPI")] public static extern int SUEntitiesAddImage(Ref entities, Ref image);
}
