// Native Godot Resource export. Keep rotation centers as scalar Float64
// arrays, not Vector2 (which would silently quantize to Float32). Resource
// names, image resolutions and asset ordering are exactly the Scratch order.
const quote=JSON.stringify;
function assetResource(target) {
 const lines=['[gd_resource type="Resource" format=3]','','[ext_resource type="Script" path="res://costume_library.gd" id="script"]'];
 const textures=[],sounds=[];
 for(const [i,c] of target.costumes.entries()){
  const id='costume_'+i;lines.push(`[ext_resource type="Texture2D" path="res://${c.file}" id="${id}"]`);textures.push(`ExtResource("${id}")`);
 }
 for(const [i,s] of target.sounds.entries()){
  const id='audio_'+i;lines.push(`[ext_resource type="AudioStream" path="res://${s.file}" id="${id}"]`);sounds.push(`ExtResource("${id}")`);
 }
 function packed(type,values){return type+'('+values.join(', ')+')';}
 const xs=target.costumes.map(c=>c.rotationCenterX??0),ys=target.costumes.map(c=>c.rotationCenterY??0),resolutions=target.costumes.map(c=>c.bitmapResolution||1);
 const decimal=n=>Object.is(n,-0)?'-0.0':String(n);
 const bits=values=>{const b=Buffer.alloc(values.length*8);values.forEach((n,i)=>b.writeDoubleLE(n,i*8));return packed('PackedByteArray',[...b]);};
 const xText=packed('PackedFloat64Array',xs.map(decimal)),yText=packed('PackedFloat64Array',ys.map(decimal)),resolutionText=packed('PackedFloat64Array',resolutions.map(decimal));

 lines.push('','[resource]','script = ExtResource("script")',
   'costume_names = '+packed('PackedStringArray',target.costumes.map(c=>quote(c.name))),
   'textures = Array[Texture2D](['+textures.join(', ')+'])',
   'center_x = '+xText,
   'center_y = '+yText,
   'bitmap_resolution = '+resolutionText,
   'original_x_display = '+xText,
   'original_y_display = '+yText,
   'original_resolution_display = '+resolutionText,
   'original_x_bits = '+bits(xs),
   'original_y_bits = '+bits(ys),
   'original_resolution_bits = '+bits(resolutions),
   'vector_format = '+packed('PackedByteArray',target.costumes.map(c=>c.dataFormat.toLowerCase()==='svg'?1:0)),
   'sound_names = '+packed('PackedStringArray',target.sounds.map(s=>quote(s.name))),
   'streams = Array[AudioStream](['+sounds.join(', ')+'])','');
 return lines.join('\n');
}
module.exports={assetResource};
