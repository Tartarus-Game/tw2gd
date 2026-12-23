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
 lines.push('','[resource]','script = ExtResource("script")',
   'costume_names = '+packed('PackedStringArray',target.costumes.map(c=>quote(c.name))),
   'textures = Array[Texture2D](['+textures.join(', ')+'])',
   'center_x = '+packed('PackedFloat64Array',target.costumes.map(c=>String(c.rotationCenterX??0))),
   'center_y = '+packed('PackedFloat64Array',target.costumes.map(c=>String(c.rotationCenterY??0))),
   'bitmap_resolution = '+packed('PackedFloat64Array',target.costumes.map(c=>String(c.bitmapResolution||1))),
   'vector_format = '+packed('PackedByteArray',target.costumes.map(c=>c.dataFormat.toLowerCase()==='svg'?1:0)),
   'sound_names = '+packed('PackedStringArray',target.sounds.map(s=>quote(s.name))),
   'streams = Array[AudioStream](['+sounds.join(', ')+'])','');
 return lines.join('\n');
}
module.exports={assetResource};
