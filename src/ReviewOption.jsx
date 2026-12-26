import React from 'react';

export default function ReviewOption({title,hint,...input}){
 const hintId=React.useId();
 return <label className="review-option">
  <input type="checkbox" {...input} aria-label={input['aria-label']||title} aria-describedby={hint?hintId:undefined}/>
  <span><strong>{title}</strong>{hint&&<small id={hintId}>{hint}</small>}</span>
 </label>;
}
